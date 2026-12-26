import type { DynamicStructuredTool } from "@langchain/core/tools";

import { UnknownStrategyError } from "../domain/errors.js";
import type { BudgetedModelFactory, ReasoningStrategy } from "./contracts.js";
import { createPlanAndExecuteStrategy } from "./plan-and-execute.js";
import { createReactStrategy } from "./react.js";
import { withReflection } from "./reflection.js";

// Registry de estratégias (contracts/chat-api.md §3, research R5): nome →
// fábrica. Deps chegam por request — orçamento, sinal e store variam por
// execução. Nada é lido do ambiente aqui: createModel só roda dentro de
// run() no caminho default; testes injetam fakes e nunca tocam `.env`.

export interface StrategyFactoryDeps {
  makeModel: BudgetedModelFactory;
  tools: DynamicStructuredTool[];
  maxIterations: number;
  signal?: AbortSignal;
  maxReflection?: number;
}

export type StrategyFactory = (deps: StrategyFactoryDeps) => ReasoningStrategy;

export type StrategyRegistry = Record<string, StrategyFactory>;

export function createStrategyRegistry(): StrategyRegistry {
  return {
    react: (deps) => createReactStrategy(deps),
    "plan-and-execute": (deps) => createPlanAndExecuteStrategy(deps),
  };
}

// Resolução: nome primeiro (422 antes de qualquer instanciação), depois a
// decoração opcional — reflect:<base> da arena por flag, não por nome.
export function resolveStrategy(
  registry: StrategyRegistry,
  name: string,
  deps: StrategyFactoryDeps,
  reflect: boolean,
): ReasoningStrategy {
  const factory = registry[name];
  if (!factory) {
    throw new UnknownStrategyError(name);
  }
  const base = factory(deps);
  return reflect ? withReflection(base, deps) : base;
}

