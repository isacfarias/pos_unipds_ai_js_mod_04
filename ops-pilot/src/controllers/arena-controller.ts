import { randomUUID } from "node:crypto";

import { createPlanAndExecuteStrategy } from "../agents/plan-and-execute.js";
import { createReactStrategy } from "../agents/react.js";
import { withReflection } from "../agents/reflection.js";
import { formatTrace } from "../agents/trace.js";
import { createModel } from "../agents/model.js";
import { createOpsTools } from "../agents/tools.js";
import type { ReasoningStrategy } from "../agents/contracts.js";
import { parseArenaArgs, type StrategyName } from "../cli/options.js";
import { readModelEnv, type ModelConfig } from "../config/env.js";
import { sanitizeError, ValidationError } from "../domain/errors.js";
import type { StorePort } from "../models/store.js";
import { ArenaService, type ArenaStrategyContext } from "../services/arena-service.js";
import { OperationalService } from "../services/operational-service.js";

// Controller da arena (contratos §5): parsing → configuração → comparação
// cancelável → saída formatada. Exits: 0 completed/help, 1 falha/timeout/
// limite, 2 uso/config inválidos, 130 cancelamento explícito (Ctrl+C ou
// sinal injetado já abortado). Segundo SIGINT sai imediatamente.

const USAGE = `uso: npm run arena -- "input" [--strategies react,plan-and-execute,reflect:react,reflect:plan-and-execute] [--max-iterations N]
  posicional           texto do pedido (obrigatório)
  --strategies         react, plan-and-execute e variantes reflect:* (padrão: bases)
  --max-iterations     inteiro positivo (padrão: 16; alias: --max-interations)
  --help               esta mensagem`;

export interface ArenaStrategyDeps {
  makeModel: import("../agents/contracts.js").BudgetedModelFactory;
  tools: import("@langchain/core/tools").DynamicStructuredTool[];
  maxIterations: number;
  signal?: AbortSignal;
}

// Despacho de nomes (contracts/reflection.md §8): reflect:<base> envolve a
// estratégia base com withReflection; nomes base seguem inalterados.
export function createArenaStrategy(
  name: string,
  deps: ArenaStrategyDeps,
): ReasoningStrategy {
  if (name.startsWith("reflect:")) {
    const base = createArenaStrategy(name.slice("reflect:".length), deps);
    return withReflection(base, deps);
  }
  return name === "react"
    ? createReactStrategy(deps)
    : createPlanAndExecuteStrategy(deps);
}

export interface ArenaControllerDeps {
  print?: (line: string) => void;
  readEnv?: () => ModelConfig;
  signal?: AbortSignal; // cancelamento programático injetado (testes)
  createStrategy?: (
    name: string,
    ctx: ArenaStrategyContext,
  ) => ReasoningStrategy;
  registerSigint?: (handler: () => void) => () => void;
  exitNow?: (code: number) => never;
}

export async function runArena(
  argv: readonly string[],
  deps: ArenaControllerDeps = {},
): Promise<number> {
  const print = deps.print ?? ((line: string) => console.log(line));
  const exitNow = deps.exitNow ?? ((code: number) => process.exit(code));

  // 1) Uso: erros de parsing saem 2 sem tocar ambiente ou modelo.
  let args;
  try {
    args = parseArenaArgs(argv);
  } catch (error) {
    if (error instanceof ValidationError) {
      print(`error: ${error.message}`);
      print(USAGE);
      return 2;
    }
    throw error;
  }
  if (args.help) {
    print(USAGE);
    return 0;
  }

  // 2) Configuração antes de qualquer chamada remota: inválida → 2.
  let config: ModelConfig;
  try {
    config = (deps.readEnv ?? (() => readModelEnv()))();
  } catch (error) {
    const safe = sanitizeError(error);
    print(`error: ${safe.code} ${safe.message}`);
    return 2;
  }

  // 3) AbortController da comparação + SIGINT + sinal injetado.
  const comparison = new AbortController();
  let sigintCount = 0;
  const unregisterSigint = (
    deps.registerSigint ??
    ((handler) => {
      process.on("SIGINT", handler);
      return () => {
        process.off("SIGINT", handler);
      };
    })
  )(() => {
    sigintCount += 1;
    if (sigintCount > 1) {
      exitNow(130); // segundo Ctrl+C: saída imediata, sem finalização elegante
    }
    comparison.abort();
  });

  const external = deps.signal;
  const onExternalAbort = () => comparison.abort();
  if (external?.aborted) {
    comparison.abort();
  } else {
    external?.addEventListener("abort", onExternalAbort, { once: true });
  }

  const env: NodeJS.ProcessEnv = {
    OPENROUTER_API_KEY: config.apiKey,
    OPENROUTER_MODEL: config.model,
  };
  const createStrategy =
    deps.createStrategy ??
    ((name: string, ctx: ArenaStrategyContext) => {
      const service = new OperationalService(ctx.store, {
        createId: () => randomUUID(),
        now: () => new Date(),
      });
      const strategyDeps: ArenaStrategyDeps = {
        makeModel: (budget, signal) => createModel({ budget, signal, env }),
        tools: createOpsTools(service),
        maxIterations: args.maxIterations,
        signal: ctx.signal,
      };
      return createArenaStrategy(name, strategyDeps);
    });

  try {
    const arena = new ArenaService({ createStrategy });
    const report = await arena.run({
      input: args.input,
      strategies: args.strategies,
      signal: comparison.signal,
    });

    // 4) Saída: header volátil + seção por estratégia, sem fabricar resultados.
    print("arena storage=in-memory volatile=true");
    print("warning: estado volátil — dados descartados ao encerrar o processo");
    for (const entry of report.entries) {
      print(`== ${entry.name} ==`);
      if (entry.skipped || !entry.result) {
        print("status: skipped (not started — comparison cancelled)");
        continue;
      }
      const run = entry.result;
      print(`status: ${run.status}`);
      print(`answer: ${run.answer}`);
      if (run.trace.length > 0) {
        print("trace:");
        print(formatTrace(run.trace));
      }
      print(`metrics: llmCalls=${run.metrics.llmCalls} latencyMs=${run.metrics.latencyMs}`);
      if (run.error) {
        print(`error: ${run.error.code} ${run.error.message}`);
      }
    }

    // 5) Exit: cancelamento domina o agregado, mesmo com falha anterior.
    if (report.cancelled) return 130;
    const allCompleted = report.entries.every(
      (entry) => entry.result?.status === "completed",
    );
    return allCompleted ? 0 : 1;
  } finally {
    unregisterSigint();
    external?.removeEventListener("abort", onExternalAbort);
  }
}
