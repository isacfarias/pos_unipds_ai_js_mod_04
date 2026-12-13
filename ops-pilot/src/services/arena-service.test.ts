import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ReasoningResult, ReasoningStrategy } from "../agents/contracts.js";
import { MemoryStore } from "../models/memory-store.js";
import type { StorePort } from "../models/store.js";
import { ArenaService } from "./arena-service.js";
import { fixedClock, sequentialUuids } from "../testing/fake-model.js";
import { OperationalService } from "./operational-service.js";

// T037 — arena sequencial com fakes: mesmo input, store isolado por
// estratégia, semeadura automática, isolamento de falha e cancelamento.

const result = (status: ReasoningResult["status"], answer = "a"): ReasoningResult => ({
  status,
  answer,
  trace: [{ seq: 1, type: "answer", content: answer, status }],
  metrics: { llmCalls: 1, latencyMs: 5 },
});

const fakeStrategy = (
  name: string,
  behavior: (input: string, ctx: { store: StorePort }) => Promise<ReasoningResult> | ReasoningResult,
): { strategy: ReasoningStrategy; ctxs: { store: StorePort }[] } => {
  const ctxs: { store: StorePort }[] = [];
  return {
    ctxs,
    strategy: {
      name,
      run: (input: string) => Promise.resolve(behavior(input, ctxs[0])),
    } as ReasoningStrategy & { ctxs: unknown },
  };
};

function makeArena(
  behaviors: Record<string, (input: string, ctx: { store: StorePort }) => Promise<ReasoningResult> | ReasoningResult>,
) {
  const created: { name: string; ctx: { store: StorePort } }[] = [];
  const stores: MemoryStore[] = [];
  const arena = new ArenaService({
    makeStore: () => {
      const store = new MemoryStore();
      stores.push(store);
      return store;
    },
    createStrategy: (name, ctx) => {
      created.push({ name, ctx });
      const behavior = behaviors[name];
      assert.ok(behavior, `unexpected strategy ${name}`);
      return {
        name,
        run: (input: string) => Promise.resolve(behavior(input, ctx)),
      };
    },
  });
  return { arena, created, stores };
}

describe("ArenaService (US3)", () => {
  it("roda sequencialmente com mesmo input e stores distintos semeados", async () => {
    const { arena, created, stores } = makeArena({
      react: () => result("completed"),
      "plan-and-execute": () => result("completed"),
    });
    const order: string[] = [];
    const arena2 = new ArenaService({
      makeStore: () => new MemoryStore(),
      createStrategy: (name, ctx) => {
        order.push(name);
        return {
          name,
          run: async () => {
            assert.equal((await ctx.store.listServices()).length, 5); // semeado
            return result("completed");
          },
        };
      },
    });
    const report = await arena2.run({
      input: "pergunta única",
      strategies: ["react", "plan-and-execute"],
    });
    assert.deepEqual(order, ["react", "plan-and-execute"]);
    assert.equal(report.entries.length, 2);
    assert.ok(report.entries.every((e) => e.result?.status === "completed"));
    assert.equal(report.cancelled, false);

    const report2 = await arena.run({
      input: "pergunta única",
      strategies: ["react", "plan-and-execute"],
    });
    assert.notEqual(stores[0], stores[1]); // instâncias distintas
    assert.equal(created.length, 2);
    assert.equal(report2.entries.length, 2);
  });

  it("mutação em uma estratégia não vaza para a seguinte", async () => {
    const observed: number[] = [];
    const { arena } = makeArena({
      react: async (_input, ctx) => {
        const svc = new OperationalService(ctx.store, {
          createId: sequentialUuids(),
          now: fixedClock(),
        });
        await svc.openIncident({ title: "i", serviceId: "auth", severity: "low" });
        observed.push((await ctx.store.listIncidents()).length);
        return result("completed");
      },
      "plan-and-execute": async (_input, ctx) => {
        observed.push((await ctx.store.listIncidents()).length);
        return result("completed");
      },
    });
    await arena.run({ input: "x", strategies: ["react", "plan-and-execute"] });
    assert.deepEqual(observed, [1, 0]); // isolamento entre stores
  });

  it("falha/limite em uma não impede a seguinte", async () => {
    const { arena } = makeArena({
      react: () => result("failed"),
      "plan-and-execute": () => result("completed"),
    });
    const report = await arena.run({
      input: "x",
      strategies: ["react", "plan-and-execute"],
    });
    assert.equal(report.entries[0].result?.status, "failed");
    assert.equal(report.entries[1].result?.status, "completed");
    assert.equal(report.cancelled, false);
  });

  it("estrategia cancelada interrompe a comparação sem iniciar as restantes", async () => {
    const { arena, created } = makeArena({
      react: () => result("cancelled"),
      "plan-and-execute": () => result("completed"),
    });
    const report = await arena.run({
      input: "x",
      strategies: ["react", "plan-and-execute"],
    });
    assert.equal(report.cancelled, true);
    assert.equal(created.length, 1); // segunda nunca foi instanciada
    assert.equal(report.entries[0].result?.status, "cancelled");
    assert.equal(report.entries[1].skipped, true);
    assert.equal(report.entries[1].result, undefined);
  });

  it("sinal pré-abortado não inicia nenhuma estratégia", async () => {
    const { arena, created, stores } = makeArena({
      react: () => result("completed"),
      "plan-and-execute": () => result("completed"),
    });
    const report = await arena.run({
      input: "x",
      strategies: ["react", "plan-and-execute"],
      signal: AbortSignal.abort(),
    });
    assert.equal(report.cancelled, true);
    assert.equal(created.length, 0);
    assert.equal(stores.length, 0);
    assert.ok(report.entries.every((e) => e.skipped));
  });

  it("run que lança exceção vira entrada failed e a comparação segue", async () => {
    const { arena } = makeArena({
      react: () => {
        throw new Error("bug interno");
      },
      "plan-and-execute": () => result("completed"),
    });
    const report = await arena.run({
      input: "x",
      strategies: ["react", "plan-and-execute"],
    });
    assert.equal(report.entries[0].result?.status, "failed");
    assert.equal(report.entries[0].result?.error?.code, "INTERNAL_ERROR");
    assert.equal(report.entries[1].result?.status, "completed");
  });

  it("propaga o sinal da comparação para cada estratégia", async () => {
    const controller = new AbortController();
    const seen: (AbortSignal | undefined)[] = [];
    const arena = new ArenaService({
      makeStore: () => new MemoryStore(),
      createStrategy: (name, ctx) => {
        seen.push(ctx.signal);
        return { name, run: async () => result("completed") };
      },
    });
    await arena.run({
      input: "x",
      strategies: ["react"],
      signal: controller.signal,
    });
    assert.equal(seen[0], controller.signal);
  });
});
