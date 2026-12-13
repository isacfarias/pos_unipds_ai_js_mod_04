import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DynamicStructuredTool } from "@langchain/core/tools";

import { MemoryStore } from "../models/memory-store.js";
import { freshFixtures } from "../seed/fixtures.js";
import { OperationalService } from "../services/operational-service.js";
import {
  FakeChatModel,
  fixedClock,
  sequentialUuids,
  stepClock,
  type FakeStep,
} from "../testing/fake-model.js";
import { instrumentModel } from "./model.js";
import { createReactStrategy } from "./react.js";
import { createOpsTools } from "./tools.js";
import type {
  ActionEvent,
  AnswerEvent,
  ObservationEvent,
} from "./contracts.js";

// T019 — estratégia ReAct: trace tipado, métricas, limites, cancelamento e
// ferramenta inválida — tudo com modelo fake, sem rede.

async function makeStrategy(steps: FakeStep[], maxIterations = 8, signal?: AbortSignal) {
  const store = new MemoryStore();
  await store.applyFixtures(freshFixtures());
  const service = new OperationalService(store, {
    createId: sequentialUuids(),
    now: fixedClock(),
  });
  const fake = new FakeChatModel(steps);
  const strategy = createReactStrategy({
    makeModel: (budget, sig) => instrumentModel(fake, budget, sig ?? signal),
    tools: createOpsTools(service) as DynamicStructuredTool[],
    maxIterations,
    signal,
    now: stepClock(5),
  });
  return { strategy, fake, store };
}

describe("createReactStrategy (US2)", () => {
  it("executa tool call e produz trace thought→action→observation→answer", async () => {
    const { strategy, fake } = await makeStrategy([
      {
        kind: "message",
        content: "Vou listar os alertas firing.",
        toolCalls: [
          { id: "tc-1", name: "list_alerts", args: { status: "firing" } },
        ],
      },
      { kind: "message", content: "Há 3 alertas firing." },
    ]);

    const result = await strategy.run("como está o plantão?");

    assert.equal(result.status, "completed");
    assert.equal(result.answer, "Há 3 alertas firing.");
    assert.equal(result.metrics.llmCalls, 2);
    assert.equal(fake.calls.length, 2);

    const types = result.trace.map((e) => e.type);
    assert.deepEqual(types, ["thought", "action", "observation", "answer"]);

    const action = result.trace[1] as ActionEvent;
    assert.equal(action.tool, "list_alerts");
    assert.deepEqual(action.args, { status: "firing" });

    const observation = result.trace[2] as ObservationEvent;
    assert.equal(observation.outcome, "success");
    assert.equal(
      (observation.result as { alerts: unknown[] }).alerts.length,
      3,
    );

    const answer = result.trace[3] as AnswerEvent;
    assert.equal(answer.status, "completed");
  });

  it("limita em iteration_limit quando o orçamento acaba", async () => {
    const { strategy, fake } = await makeStrategy(
      [
        {
          kind: "message",
          content: "verificando",
          toolCalls: [
            { id: "tc-1", name: "list_alerts", args: { status: "firing" } },
          ],
        },
        { kind: "message", content: "nunca chega" },
      ],
      1,
    );

    const result = await strategy.run("status?");
    assert.equal(result.status, "iteration_limit");
    assert.equal(result.metrics.llmCalls, 1);
    assert.equal(fake.calls.length, 1); // 2ª chamada bloqueada antes do envio
    assert.equal(result.error?.code, "ITERATION_LIMIT");
    assert.ok(result.answer.length > 0); // resposta local, sem nova chamada
  });

  it("args inválidos de tool: observation de erro sem action, run completa", async () => {
    const { strategy } = await makeStrategy([
      {
        kind: "message",
        content: "tentando",
        toolCalls: [
          { id: "bad-1", name: "list_alerts", args: { status: "bogus" } },
        ],
      },
      { kind: "message", content: "Recebi um erro de validação." },
    ]);

    const result = await strategy.run("status?");
    assert.equal(result.status, "completed");

    const actions = result.trace.filter((e) => e.type === "action");
    assert.equal(actions.length, 0);

    const observation = result.trace.find(
      (e) => e.type === "observation",
    ) as ObservationEvent;
    assert.equal(observation.toolCallId, "bad-1");
    assert.equal(observation.outcome, "error");
  });

  it("ferramenta desconhecida: observation de erro sem action", async () => {
    const { strategy } = await makeStrategy([
      {
        kind: "message",
        content: "tentando",
        toolCalls: [{ id: "u-1", name: "rm_production", args: {} }],
      },
      { kind: "message", content: "A ferramenta não existe." },
    ]);

    const result = await strategy.run("status?");
    const observation = result.trace.find(
      (e) => e.type === "observation",
    ) as ObservationEvent;
    assert.equal(observation.outcome, "error");
    assert.equal(result.trace.filter((e) => e.type === "action").length, 0);
  });

  it("sinal pré-abortado → cancelled sem chamada ao modelo", async () => {
    const signal = AbortSignal.abort();
    const { strategy, fake } = await makeStrategy(
      [{ kind: "message", content: "nunca" }],
      8,
      signal,
    );

    const result = await strategy.run("status?");
    assert.equal(result.status, "cancelled");
    assert.equal(result.metrics.llmCalls, 0);
    assert.equal(fake.calls.length, 0);
    assert.equal(result.error?.code, "EXECUTION_CANCELLED");
  });

  it("abort em voo → cancelled e a tentativa enviada conta", async () => {
    const controller = new AbortController();
    const { strategy, fake } = await makeStrategy(
      [{ kind: "never" }],
      8,
      controller.signal,
    );

    const run = strategy.run("status?");
    setTimeout(() => controller.abort(), 10);
    const result = await run;
    assert.equal(result.status, "cancelled");
    assert.equal(result.metrics.llmCalls, 1);
    assert.equal(fake.calls.length, 1);
  });

  it("erro abort-like do transporte → failed/MODEL_TIMEOUT", async () => {
    const { strategy } = await makeStrategy([
      {
        kind: "error",
        error: new DOMException("timed out", "TimeoutError"),
      },
    ]);

    const result = await strategy.run("status?");
    assert.equal(result.status, "failed");
    assert.equal(result.error?.code, "MODEL_TIMEOUT");
    assert.equal(result.metrics.llmCalls, 1);
  });

  it("runs independentes não compartilham orçamento", async () => {
    const store = new MemoryStore();
    await store.applyFixtures(freshFixtures());
    const service = new OperationalService(store, {
      createId: sequentialUuids(),
      now: fixedClock(),
    });
    const fakes = [
      new FakeChatModel([{ kind: "message", content: "r1" }]),
      new FakeChatModel([{ kind: "message", content: "r2" }]),
    ];
    let index = 0;
    const strategy = createReactStrategy({
      makeModel: (b, s) => instrumentModel(fakes[index++], b, s),
      tools: createOpsTools(service) as DynamicStructuredTool[],
      maxIterations: 1,
      now: stepClock(5),
    });

    const r1 = await strategy.run("a");
    const r2 = await strategy.run("b");
    assert.equal(r1.status, "completed");
    assert.equal(r2.status, "completed");
    assert.equal(r1.metrics.llmCalls, 1);
    assert.equal(r2.metrics.llmCalls, 1);
  });
});
