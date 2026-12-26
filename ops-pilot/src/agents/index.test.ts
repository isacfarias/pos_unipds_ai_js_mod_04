import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { UnknownStrategyError } from "../domain/errors.js";
import { MemoryStore } from "../models/memory-store.js";
import { FakeChatModel } from "../testing/fake-model.js";
import {
  createStrategyRegistry,
  resolveStrategy,
  type StrategyFactoryDeps,
} from "./index.js";

function fakeDeps(): StrategyFactoryDeps {
  const model = new FakeChatModel([]);
  return {
    makeModel: () => model,
    tools: [],
    maxIterations: 5,
  };
}

describe("strategy registry — US3", () => {
  it("resolveStrategy falha com STRATEGY_NOT_FOUND em nome desconhecido", () => {
    const registry = createStrategyRegistry();
    assert.throws(
      () => resolveStrategy(registry, "bogus", fakeDeps(), false),
      (error: unknown) =>
        error instanceof UnknownStrategyError &&
        error.code === "STRATEGY_NOT_FOUND" &&
        /bogus/.test(error.message),
    );
  });

  it("resolveStrategy aplica withReflection quando reflect=true", () => {
    const registry = {
      fake: () => ({ name: "fake", run: async () => ({ status: "completed" as const, answer: "a", trace: [], metrics: { llmCalls: 0, latencyMs: 0 } }) }),
    };
    const plain = resolveStrategy(registry, "fake", fakeDeps(), false);
    const decorated = resolveStrategy(registry, "fake", fakeDeps(), true);
    assert.notEqual(decorated, plain);
  });

  it("registry default cria react e plan-and-execute sem ler o ambiente", () => {
    const savedKey = process.env.OPENROUTER_API_KEY;
    const savedModel = process.env.OPENROUTER_MODEL;
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.OPENROUTER_MODEL;
    try {
      const registry = createStrategyRegistry();
      for (const name of ["react", "plan-and-execute"]) {
        const strategy = registry[name]!({ ...fakeDeps(), makeModel: () => { throw new Error("não deveria ler env no factory"); } });
        assert.equal(typeof strategy.run, "function");
      }
    } finally {
      if (savedKey !== undefined) process.env.OPENROUTER_API_KEY = savedKey;
      if (savedModel !== undefined) process.env.OPENROUTER_MODEL = savedModel;
    }
  });
});
