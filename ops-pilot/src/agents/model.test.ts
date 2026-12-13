import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HumanMessage } from "@langchain/core/messages";

import { readModelEnv } from "../config/env.js";
import {
  ConfigurationError,
  ExecutionCancelledError,
  IterationLimitError,
  ModelTimeoutError,
  ModelUnavailableError,
} from "../domain/errors.js";
import { FakeChatModel } from "../testing/fake-model.js";
import { BudgetController } from "./budget.js";
import { instrumentModel } from "./model.js";

// T018 — configuração lazy e transporte instrumentado: contagem única por
// tentativa enviada, bloqueio antes do envio, timeout e cancelamento.

const msg = () => [new HumanMessage("oi")];

describe("readModelEnv", () => {
  it("exige as duas variáveis sem vazar valores na mensagem", () => {
    const env = { OPENROUTER_API_KEY: "segredo-xpto" };
    try {
      readModelEnv(env);
      assert.fail("deveria lançar");
    } catch (error) {
      assert.ok(error instanceof ConfigurationError);
      assert.ok(!error.message.includes("segredo-xpto"));
    }
  });

  it("aceita configuração completa", () => {
    assert.deepEqual(
      readModelEnv({ OPENROUTER_API_KEY: "k", OPENROUTER_MODEL: "m" }),
      { apiKey: "k", model: "m" },
    );
  });
});

describe("instrumentModel", () => {
  it("conta uma unidade por chamada bem-sucedida", async () => {
    const fake = new FakeChatModel([{ kind: "message", content: "ok" }]);
    const budget = new BudgetController(4);
    const model = instrumentModel(fake, budget);
    await model.invoke(msg());
    assert.equal(budget.count, 1);
    assert.equal(fake.calls.length, 1);
  });

  it("tentativa enviada que falha também conta", async () => {
    const fake = new FakeChatModel([
      { kind: "error", error: new Error("boom 500") },
    ]);
    const budget = new BudgetController(4);
    const model = instrumentModel(fake, budget);
    await assert.rejects(() => model.invoke(msg()), ModelUnavailableError);
    assert.equal(budget.count, 1);
    assert.equal(fake.calls.length, 1);
  });

  it("bloqueia a chamada N+1 antes do envio — sem contar nem invocar", async () => {
    const fake = new FakeChatModel([
      { kind: "message", content: "ok" },
      { kind: "message", content: "ok2" },
    ]);
    const budget = new BudgetController(1);
    const model = instrumentModel(fake, budget);
    await model.invoke(msg());
    await assert.rejects(() => model.invoke(msg()), IterationLimitError);
    assert.equal(budget.count, 1);
    assert.equal(fake.calls.length, 1); // nunca foi enviada
  });

  it("sinal pré-abortado cancela sem reservar orçamento", async () => {
    const signal = AbortSignal.abort();
    const fake = new FakeChatModel([{ kind: "message", content: "ok" }]);
    const budget = new BudgetController(4);
    const model = instrumentModel(fake, budget, signal);
    await assert.rejects(() => model.invoke(msg()), ExecutionCancelledError);
    assert.equal(budget.count, 0);
    assert.equal(fake.calls.length, 0);
  });

  it("abort durante chamada em voo → ExecutionCancelledError, tentativa conta", async () => {
    const controller = new AbortController();
    const fake = new FakeChatModel([{ kind: "never" }]);
    const budget = new BudgetController(4);
    const model = instrumentModel(fake, budget, controller.signal);
    const pending = model.invoke(msg());
    setTimeout(() => controller.abort(), 10);
    await assert.rejects(() => pending, ExecutionCancelledError);
    assert.equal(budget.count, 1);
    assert.equal(fake.calls.length, 1);
  });

  it("erro abort-like com sinal vivo → ModelTimeoutError", async () => {
    const fake = new FakeChatModel([
      { kind: "error", error: new DOMException("The operation timed out", "TimeoutError") },
    ]);
    const budget = new BudgetController(4);
    const model = instrumentModel(fake, budget);
    await assert.rejects(() => model.invoke(msg()), ModelTimeoutError);
    assert.equal(budget.count, 1);
  });
});
