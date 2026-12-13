import type { ReasoningResult, ReasoningStrategy } from "../agents/contracts.js";
import { sanitizeError } from "../domain/errors.js";
import { MemoryStore } from "../models/memory-store.js";
import type { StorePort } from "../models/store.js";
import { SeedService } from "./seed-service.js";

// Arena (US3, contracts §5): sequencial, mesmo input, um store novo semeado
// por estratégia. Falha/timeout/limite não impedem as seguintes; cancelamento
// explícito encerra a comparação e marca as restantes como não iniciadas.

export interface ArenaStrategyContext {
  store: StorePort;
  signal?: AbortSignal;
}

export interface ArenaDeps {
  createStrategy: (
    name: string,
    ctx: ArenaStrategyContext,
  ) => ReasoningStrategy;
  makeStore?: () => StorePort;
}

export interface ArenaRunOptions {
  input: string;
  strategies: string[];
  signal?: AbortSignal;
}

export interface ArenaEntry {
  name: string;
  result?: ReasoningResult;
  skipped?: boolean;
}

export interface ArenaReport {
  entries: ArenaEntry[];
  cancelled: boolean;
}

export class ArenaService {
  constructor(private readonly deps: ArenaDeps) {}

  async run(options: ArenaRunOptions): Promise<ArenaReport> {
    const entries: ArenaEntry[] = [];
    let cancelled = options.signal?.aborted === true;

    for (const name of options.strategies) {
      if (cancelled || options.signal?.aborted) {
        entries.push({ name, skipped: true });
        continue;
      }

      const store = (this.deps.makeStore ?? (() => new MemoryStore()))();
      await new SeedService(store).seed(); // estado inicial idêntico por run
      const strategy = this.deps.createStrategy(name, {
        store,
        signal: options.signal,
      });

      let run: ReasoningResult;
      try {
        run = await strategy.run(options.input);
      } catch (error) {
        // Falha não prevista vira resultado terminal local; a comparação
        // segue para as demais estratégias.
        run = {
          status: "failed",
          answer: "Execução encerrada por falha.",
          trace: [],
          metrics: { llmCalls: 0, latencyMs: 0 },
          error: sanitizeError(error),
        };
      }
      entries.push({ name, result: run });

      if (run.status === "cancelled" || options.signal?.aborted) {
        cancelled = true; // próximas entradas serão skipped
      }
    }

    return { entries, cancelled };
  }
}
