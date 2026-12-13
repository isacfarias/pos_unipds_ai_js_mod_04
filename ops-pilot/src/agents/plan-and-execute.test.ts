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
import { createPlanAndExecuteStrategy } from "./plan-and-execute.js";
import { createOpsTools } from "./tools.js";

// T020 — plan-and-execute: plano, executor por passo, replanner, limite de
// 8 passos cumulativos e precedência de término (contratos §4).

async function makeStrategy(steps: FakeStep[], maxIterations = 16, signal?: AbortSignal) {
  const store = new MemoryStore();
  await store.applyFixtures(freshFixtures());
  const service = new OperationalService(store, {
    createId: sequentialUuids(),
    now: fixedClock(),
  });
  const fake = new FakeChatModel(steps);
  const strategy = createPlanAndExecuteStrategy({
    makeModel: (budget, sig) => instrumentModel(fake, budget, sig ?? signal),
    tools: createOpsTools(service) as DynamicStructuredTool[],
    maxIterations,
    signal,
    now: stepClock(5),
  });
  return { strategy, fake };
}

const planJson = (steps: string[]) =>
  JSON.stringify({ steps });
const replanJson = (steps: string[], answer: string | null) =>
  JSON.stringify({ steps, answer });

describe("createPlanAndExecuteStrategy (US2)", () => {
  it("plano de 2 passos: plan→action/observation→critique→answer", async () => {
    const { strategy, fake } = await makeStrategy([
      { kind: "message", content: planJson(["listar alertas", "resumir"]) },
      {
        kind: "message",
        content: "verificando",
        toolCalls: [
          { id: "tc-1", name: "list_alerts", args: { status: "firing" } },
        ],
      },
      { kind: "message", content: "3 alertas firing" },
      { kind: "message", content: replanJson(["resumir"], null) },
      { kind: "message", content: "Estado estável" },
      { kind: "message", content: replanJson([], "Resposta final.") },
    ]);

    const result = await strategy.run("avalie o plantão");
    assert.equal(result.status, "completed");
    assert.equal(result.answer, "Resposta final.");
    assert.equal(result.metrics.llmCalls, 6); // planner+2exec+repl+1exec+repl
    assert.equal(fake.calls.length, 6);

    const types = result.trace.map((e) => e.type);
    assert.equal(types[0], "plan");
    assert.ok(types.includes("action"));
    assert.ok(types.includes("observation"));
    assert.equal(types.filter((t) => t === "critique").length, 2);
    assert.equal(types[types.length - 1], "answer");
  });

  it("plano vazio completa sem executor", async () => {
    const { strategy } = await makeStrategy([
      { kind: "message", content: planJson([]) },
    ]);
    const result = await strategy.run("nada a fazer");
    assert.equal(result.status, "completed");
    assert.equal(result.metrics.llmCalls, 1);
    assert.equal(result.trace.filter((e) => e.type === "action").length, 0);
  });

  it("planner com mais de 8 passos → failed/MODEL_OUTPUT_INVALID", async () => {
    const { strategy } = await makeStrategy([
      {
        kind: "message",
        content: planJson(Array.from({ length: 9 }, (_, i) => `p${i}`)),
      },
    ]);
    const result = await strategy.run("tarefa grande");
    assert.equal(result.status, "failed");
    assert.equal(result.error?.code, "MODEL_OUTPUT_INVALID");
    assert.equal(result.metrics.llmCalls, 1);
  });

  it("replanner excede capacidade antes de 8 passos → MODEL_OUTPUT_INVALID", async () => {
    const { strategy } = await makeStrategy([
      { kind: "message", content: planJson(["p1"]) },
      { kind: "message", content: "done" },
      {
        kind: "message",
        content: replanJson(
          Array.from({ length: 8 }, (_, i) => `n${i}`), // capacidade: 7
          null,
        ),
      },
    ]);
    const result = await strategy.run("tarefa");
    assert.equal(result.status, "failed");
    assert.equal(result.error?.code, "MODEL_OUTPUT_INVALID");
  });

  it("8 passos executados e replanner pede mais → step_limit", async () => {
    // roteiro: planner(1) + 8×(executor + replanner devolve o restante)
    const script: FakeStep[] = [
      { kind: "message", content: planJson(Array.from({ length: 8 }, (_, i) => `p${i}`)) },
    ];
    for (let i = 0; i < 8; i += 1) {
      script.push({ kind: "message", content: `done ${i}` });
      const remaining = Array.from({ length: 8 - i - 1 }, (_, j) => `p${i + j + 1}`);
      script.push(
        i === 7
          ? { kind: "message", content: replanJson(["extra"], null) } // pede mais após 8
          : { kind: "message", content: replanJson(remaining, null) },
      );
    }
    // 17 chamadas (planner + 8 executores + 8 replanners): orçamento suficiente
    // para a revisão terminal — o step_limit vence na classificação.
    const { strategy } = await makeStrategy(script, 17);
    const result = await strategy.run("muitos passos");
    assert.equal(result.status, "step_limit");
    assert.equal(result.error?.code, "STEP_LIMIT");
    assert.equal(result.metrics.llmCalls, 1 + 8 + 8);
  });

  it("sem orçamento para a revisão após o 8º passo → iteration_limit", async () => {
    const script: FakeStep[] = [
      { kind: "message", content: planJson(Array.from({ length: 8 }, (_, i) => `p${i}`)) },
    ];
    for (let i = 0; i < 7; i += 1) {
      const remaining = Array.from({ length: 8 - i - 1 }, (_, j) => `p${i + j + 1}`);
      script.push(
        { kind: "message", content: `done ${i}` },
        { kind: "message", content: replanJson(remaining, null) },
      );
    }
    script.push({ kind: "message", content: "done 7" }); // 8º passo
    // 17 chamadas: planner + 8 executores + 8 replanners → precisa de 17
    // com orçamento 16, o replanner final é bloqueado antes do envio.
    const { strategy, fake } = await makeStrategy(script, 16);
    const result = await strategy.run("muitos passos");
    assert.equal(result.status, "iteration_limit");
    assert.equal(result.metrics.llmCalls, 16);
    assert.equal(fake.calls.length, 16);
  });

  it("revisão terminal na última chamada permitida → completed", async () => {
    const script: FakeStep[] = [
      { kind: "message", content: planJson(Array.from({ length: 8 }, (_, i) => `p${i}`)) },
    ];
    for (let i = 0; i < 7; i += 1) {
      const remaining = Array.from({ length: 8 - i - 1 }, (_, j) => `p${i + j + 1}`);
      script.push(
        { kind: "message", content: `done ${i}` },
        { kind: "message", content: replanJson(remaining, null) },
      );
    }
    script.push(
      { kind: "message", content: "done 7" },
      { kind: "message", content: replanJson([], "Encerrado no limite.") },
    );
    const { strategy } = await makeStrategy(script, 17);
    const result = await strategy.run("muitos passos");
    assert.equal(result.status, "completed");
    assert.equal(result.answer, "Encerrado no limite.");
    assert.equal(result.metrics.llmCalls, 17);
  });

  it("sinal pré-abortado → cancelled sem chamadas", async () => {
    const signal = AbortSignal.abort();
    const { strategy, fake } = await makeStrategy(
      [{ kind: "message", content: planJson(["x"]) }],
      16,
      signal,
    );
    const result = await strategy.run("op");
    assert.equal(result.status, "cancelled");
    assert.equal(result.metrics.llmCalls, 0);
    assert.equal(fake.calls.length, 0);
  });

  it("abort em voo no planner → cancelled", async () => {
    const controller = new AbortController();
    const { strategy } = await makeStrategy(
      [{ kind: "never" }],
      16,
      controller.signal,
    );
    const run = strategy.run("op");
    setTimeout(() => controller.abort(), 10);
    const result = await run;
    assert.equal(result.status, "cancelled");
    assert.equal(result.metrics.llmCalls, 1);
  });

  it("timeout no planner → failed/MODEL_TIMEOUT", async () => {
    const { strategy } = await makeStrategy([
      { kind: "error", error: new DOMException("t", "TimeoutError") },
    ]);
    const result = await strategy.run("op");
    assert.equal(result.status, "failed");
    assert.equal(result.error?.code, "MODEL_TIMEOUT");
  });
});
