import assert from "node:assert/strict";
import test from "node:test";

import {
  ExecutionCancelledError,
  ModelTimeoutError,
} from "../domain/errors.js";
import {
  FakeChatModel,
  stepClock,
  type FakeStep,
} from "../testing/fake-model.js";
import { BudgetController } from "./budget.js";
import type {
  ReasoningResult,
  ReasoningStrategy,
  RunContext,
  TraceEvent,
} from "./contracts.js";
import { instrumentModel } from "./model.js";
import { withReflection } from "./reflection.js";

// Base stubada: finge um run já concluído e, opcionalmente, reserva
// unidades no orçamento compartilhado via ctx — exercitando o caminho real
// de budget injetado sem depender de agentes internos.

const BASE_TRACE: TraceEvent[] = [
  {
    seq: 1,
    type: "action",
    toolCallId: "call_1",
    tool: "list_alerts",
    args: { status: "firing" },
  },
  {
    seq: 2,
    type: "observation",
    toolCallId: "call_1",
    tool: "list_alerts",
    outcome: "success",
    result: [{ id: "a1", description: "db latência alta" }],
  },
  { seq: 3, type: "answer", content: "resposta base", status: "completed" },
];

function completedBase(overrides: Partial<ReasoningResult> = {}): ReasoningResult {
  return {
    status: "completed",
    answer: "resposta base",
    trace: BASE_TRACE.map((e) => ({ ...e })),
    metrics: { llmCalls: 2, latencyMs: 10 },
    ...overrides,
  };
}

function stubBase(
  result: ReasoningResult,
  opts: { reserves?: number } = {},
): ReasoningStrategy & { calls: { input: string; ctx?: RunContext }[] } {
  const calls: { input: string; ctx?: RunContext }[] = [];
  return {
    calls,
    name: "stub-base",
    async run(input: string, ctx?: RunContext) {
      calls.push({ input, ctx });
      for (let i = 0; i < (opts.reserves ?? 0); i += 1) {
        ctx?.budget?.reserve();
      }
      return result;
    },
  };
}

function verdict(approved: boolean, feedback: string): FakeStep {
  return {
    kind: "message",
    content: JSON.stringify({ approved, feedback }),
  };
}

function setup(steps: FakeStep[], deps: Partial<Parameters<typeof withReflection>[1]> = {}) {
  const fake = new FakeChatModel(steps);
  const makeModel = (budget: BudgetController, signal?: AbortSignal) =>
    instrumentModel(fake, budget, signal);
  return { fake, deps: { makeModel, maxIterations: 16, ...deps } };
}

test("aprovação no primeiro crítico devolve a resposta da base sem regeneração (SC-001)", async () => {
  const base = stubBase(completedBase(), { reserves: 2 });
  const { fake, deps } = setup([verdict(true, "")]);
  const result = await withReflection(base, deps).run("pedido");

  assert.equal(result.status, "completed");
  assert.equal(result.answer, "resposta base");
  const critiques = result.trace.filter((e) => e.type === "critique");
  assert.equal(critiques.length, 1);
  assert.equal(result.metrics.llmCalls, 3); // 2 base + 1 crítico
  // seq contínuo após o trace da base (answer antigo é substituído)
  assert.equal(critiques[0].seq, 3);
  const last = result.trace.at(-1);
  assert.equal(last?.type, "answer");
  assert.equal(last?.type === "answer" && last.content, "resposta base");
  assert.equal(fake.calls.length, 1);
});

test("crítico recebe o pedido e as observações do trace no prompt (FR-003)", async () => {
  const base = stubBase(completedBase());
  const { fake, deps } = setup([verdict(true, "")]);
  await withReflection(base, deps).run("liste os alertas firing");

  const prompt = JSON.stringify(fake.calls[0]);
  assert.match(prompt, /liste os alertas firing/);
  assert.match(prompt, /db latência alta/);
  assert.match(prompt, /resposta base/);
});

test("reprovação gera resposta revisada com feedback no contexto (SC-002)", async () => {
  const base = stubBase(completedBase(), { reserves: 2 });
  const { fake, deps } = setup([
    verdict(false, "faltou citar o serviço afetado"),
    { kind: "message", content: "resposta revisada com o serviço" },
    verdict(true, ""),
  ]);
  const result = await withReflection(base, deps).run("pedido");

  assert.equal(result.status, "completed");
  assert.equal(result.answer, "resposta revisada com o serviço");
  const critiques = result.trace.filter((e) => e.type === "critique");
  assert.equal(critiques.length, 2);
  assert.equal(result.metrics.llmCalls, 5); // 2 base + 2 críticos + 1 regen
  // o feedback do crítico entra no contexto da regeneração
  const regenPrompt = JSON.stringify(fake.calls[1]);
  assert.match(regenPrompt, /faltou citar o serviço afetado/);
  assert.match(regenPrompt, /resposta base/);
  // regeneração não invoca ferramentas: nenhuma tool_call registrada
  assert.equal(fake.calls.length, 3);
});

test("esgotamento de maxReflection (padrão 2) devolve última resposta com reprovações no trace (SC-003)", async () => {
  const base = stubBase(completedBase(), { reserves: 1 });
  const { deps } = setup([
    verdict(false, "f1"),
    { kind: "message", content: "v2" },
    verdict(false, "f2"),
    { kind: "message", content: "v3" },
    verdict(false, "f3"),
  ]);
  const result = await withReflection(base, deps).run("pedido");

  assert.equal(result.status, "completed");
  assert.equal(result.answer, "v3");
  const critiques = result.trace.filter((e) => e.type === "critique");
  assert.equal(critiques.length, 3); // 1 inicial + 1 por regeneração
  assert.match(
    critiques.map((c) => (c.type === "critique" ? c.content : "")).join("|"),
    /f1.*f2.*f3/,
  );
  assert.equal(result.metrics.llmCalls, 6); // 1 base + 3 críticos + 2 regen
});

test("maxReflection customizado limita regenerações", async () => {
  const base = stubBase(completedBase());
  const { deps } = setup([
    verdict(false, "f1"),
    { kind: "message", content: "v2" },
    verdict(false, "f2"),
    { kind: "message", content: "não deve ser chamada" },
  ]);
  const result = await withReflection(base, { ...deps, maxReflection: 1 }).run(
    "pedido",
  );

  assert.equal(result.status, "completed");
  assert.equal(result.answer, "v2");
  assert.equal(result.trace.filter((e) => e.type === "critique").length, 2);
});

test("base não-completed passa intacta sem avaliação nem regeneração (FR-009)", async () => {
  for (const status of ["failed", "cancelled", "iteration_limit"] as const) {
    const failed: ReasoningResult = {
      status,
      answer: "Execução encerrada por falha.",
      trace: BASE_TRACE.map((e) => ({ ...e })),
      metrics: { llmCalls: 1, latencyMs: 5 },
      error: { code: "MODEL_UNAVAILABLE", message: "x" },
    };
    const base = stubBase(failed);
    const { fake, deps } = setup([]);
    const result = await withReflection(base, deps).run("pedido");

    assert.equal(result.status, status);
    assert.deepEqual(result.trace.map((e) => e.type), ["action", "observation", "answer"]);
    assert.equal(result.metrics.llmCalls, 1);
    assert.equal(fake.calls.length, 0); // nenhuma chamada extra
  }
});

test("veredito fora do schema resulta em failed/MODEL_OUTPUT_INVALID e a tentativa conta", async () => {
  const base = stubBase(completedBase(), { reserves: 1 });
  const { deps } = setup([{ kind: "message", content: "não é json" }]);
  const result = await withReflection(base, deps).run("pedido");

  assert.equal(result.status, "failed");
  assert.equal(result.error?.code, "MODEL_OUTPUT_INVALID");
  assert.equal(result.metrics.llmCalls, 2); // 1 base + 1 crítico enviado
});

test("regeneração vazia resulta em failed/MODEL_OUTPUT_INVALID", async () => {
  const base = stubBase(completedBase());
  const { deps } = setup([
    verdict(false, "melhore"),
    { kind: "message", content: "   " },
  ]);
  const result = await withReflection(base, deps).run("pedido");

  assert.equal(result.status, "failed");
  assert.equal(result.error?.code, "MODEL_OUTPUT_INVALID");
});

test("orçamento compartilhado esgotado antes do crítico → iteration_limit sem envio", async () => {
  const base = stubBase(completedBase(), { reserves: 3 });
  const { fake, deps } = setup([verdict(true, "")], { maxIterations: 3 });
  const result = await withReflection(base, deps).run("pedido");

  assert.equal(result.status, "iteration_limit");
  assert.equal(result.metrics.llmCalls, 3);
  assert.equal(fake.calls.length, 0); // chamada bloqueada não chega ao transporte
});

test("avaliação aprovada na última chamada permitida permanece válida", async () => {
  const base = stubBase(completedBase(), { reserves: 1 });
  const { deps } = setup([verdict(true, "")], { maxIterations: 2 });
  const result = await withReflection(base, deps).run("pedido");

  assert.equal(result.status, "completed");
  assert.equal(result.metrics.llmCalls, 2);
});

test("timeout em chamada extra → failed/MODEL_TIMEOUT e a tentativa conta", async () => {
  const base = stubBase(completedBase());
  const { deps } = setup([
    { kind: "error", error: new ModelTimeoutError() },
  ]);
  const result = await withReflection(base, deps).run("pedido");

  assert.equal(result.status, "failed");
  assert.equal(result.error?.code, "MODEL_TIMEOUT");
  assert.equal(result.metrics.llmCalls, 1);
});

test("cancelamento durante o crítico → cancelled, sem novas rodadas", async () => {
  const controller = new AbortController();
  const base = stubBase(completedBase());
  const { deps } = setup([{ kind: "never" }], { signal: controller.signal });
  const promise = withReflection(base, deps).run("pedido");
  controller.abort();
  const result = await promise;

  assert.equal(result.status, "cancelled");
  assert.equal(result.error?.code, "EXECUTION_CANCELLED");
});

test("sinal já abortado na entrada → cancelled sem chamadas extras", async () => {
  const base = stubBase(completedBase());
  const { deps } = setup([verdict(true, "")], {
    signal: AbortSignal.abort(),
  });
  const result = await withReflection(base, deps).run("pedido");

  assert.equal(result.status, "cancelled");
});

test("run(input) sem ctx continua válido (contrato público retrocompatível)", async () => {
  const base = stubBase(completedBase());
  const { deps } = setup([verdict(true, "")]);
  const strategy = withReflection(base, deps);
  const result = await strategy.run("pedido");
  assert.equal(result.status, "completed");
});

test("latencyMs cobre o run decorado inteiro via relógio injetado", async () => {
  const base = stubBase(completedBase());
  const { deps } = setup([verdict(true, "")], { now: stepClock(7) });
  const result = await withReflection(base, deps).run("pedido");

  assert.ok(result.metrics.latencyMs > 0);
});
