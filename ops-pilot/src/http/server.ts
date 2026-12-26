import { randomUUID } from "node:crypto";

import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { z } from "zod";

import {
  createStrategyRegistry,
  resolveStrategy,
  type StrategyFactoryDeps,
  type StrategyRegistry,
} from "../agents/index.js";
import { createModel } from "../agents/model.js";
import { createOpsTools } from "../agents/tools.js";
import { strategyInputSchema } from "../agents/contracts.js";
import {
  DomainError,
  sanitizeError,
  UnknownStrategyError,
  ValidationError,
} from "../domain/errors.js";
import { MemoryStore } from "../models/memory-store.js";
import type { StorePort } from "../models/store.js";
import { OperationalService } from "../services/operational-service.js";

// Transporte HTTP (contracts/chat-api.md §1–2): envelope de erro único,
// 400 (schema/parse) → 422 (registry) → run com timeout de 180s (504) →
// 200 com o ReasoningResult completo, qualquer que seja o status.

export const CHAT_TIMEOUT_MS = 180_000;

// Fonte canônica: data-model.md — ChatRequest.message/.strategy/.reflect.
// `strategy` valida só tipo; existência é do registry (422), não do schema.
export const chatRequestSchema = z.strictObject({
  message: strategyInputSchema,
  strategy: z.string().trim().min(1).optional(),
  reflect: z.boolean().optional().default(false),
});

export interface ChatServerDeps {
  registry?: StrategyRegistry; // default: createStrategyRegistry()
  store?: StorePort; // compartilhado por processo; default: MemoryStore vazio
  makeModel?: StrategyFactoryDeps["makeModel"]; // lazy: só roda dentro de run()
  maxIterations?: number;
  maxReflection?: number;
  chatTimeoutMs?: number; // default CHAT_TIMEOUT_MS; injetável para testes
}

interface Issue {
  path: string;
  message: string;
}

function errorBody(
  code: string,
  message: string,
  issues?: Issue[],
): { error: { code: string; message: string; issues?: Issue[] } } {
  return { error: { code, message, ...(issues ? { issues } : {}) } };
}

export function createChatServer(deps: ChatServerDeps = {}): Express {
  const app = express();
  app.use(express.json());

  const registry = deps.registry ?? createStrategyRegistry();
  const store = deps.store ?? new MemoryStore();
  const service = new OperationalService(store, {
    createId: () => randomUUID(),
    now: () => new Date(),
  });
  const tools = createOpsTools(service);
  const makeModel =
    deps.makeModel ??
    ((budget, signal) => createModel({ budget, signal })); // env lazy por request
  const timeoutMs = deps.chatTimeoutMs ?? CHAT_TIMEOUT_MS;

  app.post("/chat", async (req: Request, res: Response) => {
    const parsed = chatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json(
        errorBody("VALIDATION_ERROR", "invalid request body",
          parsed.error.issues.map((issue) => ({
            path: issue.path.join(".") || "(body)",
            message: issue.message,
          })),
        ),
      );
      return;
    }

    const message = parsed.data.message;
    const strategyName = parsed.data.strategy ?? "react";
    const reflect = parsed.data.reflect;

    const controller = new AbortController();
    const factoryDeps: StrategyFactoryDeps = {
      makeModel,
      tools,
      maxIterations: deps.maxIterations ?? 16,
      signal: controller.signal,
      ...(deps.maxReflection !== undefined
        ? { maxReflection: deps.maxReflection }
        : {}),
    };

    // Nome primeiro (422 antes de instanciar), run depois — e o timeout do
    // servidor vence por race: o run aborta via signal em background.
    let strategy;
    try {
      strategy = resolveStrategy(registry, strategyName, factoryDeps, reflect);
    } catch (error) {
      if (error instanceof UnknownStrategyError) {
        res.status(422).json(
          errorBody("STRATEGY_NOT_FOUND", error.message),
        );
        return;
      }
      throw error;
    }

    const run = strategy.run(message);
    run.catch(() => {}); // a promessa pode ser abandonada após o 504
    let timedOut = false;
    const timeout = new Promise<"timeout">((resolve) => {
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
        resolve("timeout");
      }, timeoutMs);
      run.finally(() => clearTimeout(timer));
    });

    try {
      const result = await Promise.race([run, timeout]);
      if (timedOut || result === "timeout") {
        res
          .status(504)
          .json(errorBody("CHAT_TIMEOUT", `execution exceeded ${timeoutMs}ms`));
        return;
      }
      res.status(200).json(result);
    } catch (error) {
      if (timedOut || controller.signal.aborted) {
        res
          .status(504)
          .json(errorBody("CHAT_TIMEOUT", `execution exceeded ${timeoutMs}ms`));
        return;
      }
      if (error instanceof DomainError) {
        const status =
          error instanceof UnknownStrategyError
            ? 422
            : error instanceof ValidationError
              ? 400
              : 500;
        res.status(status).json(
          errorBody(error.code, sanitizeError(error).message),
        );
        return;
      }
      res
        .status(500)
        .json(errorBody("INTERNAL_ERROR", "internal error"));
    }
  });

  // Erros de parse do body-parser (JSON malformado, Content-Type errado):
  // mesmo envelope 400, sem instanciar estratégia.
  app.use(
    (error: unknown, _req: Request, res: Response, next: NextFunction) => {
      if (res.headersSent) return next(error);
      res.status(400).json(
        errorBody("VALIDATION_ERROR", "malformed request body", [
          { path: "(body)", message: "invalid JSON or unsupported Content-Type" },
        ]),
      );
    },
  );

  return app;
}
