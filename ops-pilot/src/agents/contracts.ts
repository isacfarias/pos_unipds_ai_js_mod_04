import { z } from "zod";

import type { BudgetController } from "./budget.js";

// Contrato comum de estratégias (contracts §1–2). Trace contém apenas
// informação operacional pública — nunca raciocínio privado do provedor.

export type TraceEventType =
  | "thought"
  | "action"
  | "observation"
  | "plan"
  | "critique"
  | "answer";

export type RunStatus =
  | "completed"
  | "iteration_limit"
  | "step_limit"
  | "failed"
  | "cancelled";

interface TraceEventBase {
  seq: number;
  type: TraceEventType;
}

export interface ThoughtEvent extends TraceEventBase {
  type: "thought";
  content: string;
}

export interface ActionEvent extends TraceEventBase {
  type: "action";
  toolCallId: string;
  tool: string;
  args: Record<string, unknown>;
}

export interface ObservationEvent extends TraceEventBase {
  type: "observation";
  toolCallId: string;
  tool: string;
  outcome: "success" | "error";
  result: unknown;
}

export interface PlanEvent extends TraceEventBase {
  type: "plan";
  steps: string[];
}

export interface CritiqueEvent extends TraceEventBase {
  type: "critique";
  content: string;
  remainingSteps: string[];
}

export interface AnswerEvent extends TraceEventBase {
  type: "answer";
  content: string;
  status: RunStatus;
}

export type TraceEvent =
  | ThoughtEvent
  | ActionEvent
  | ObservationEvent
  | PlanEvent
  | CritiqueEvent
  | AnswerEvent;

export interface RunMetrics {
  llmCalls: number;
  latencyMs: number;
}

export interface ReasoningResult {
  status: RunStatus;
  answer: string;
  trace: TraceEvent[];
  metrics: RunMetrics;
  error?: { code: string; message: string };
}

export const strategyInputSchema = z.string().trim().min(1).max(10_000);

export const DEFAULT_MAX_ITERATIONS = 16;
export const MAX_PLAN_STEPS = 8;

export interface StrategyDeps {
  signal?: AbortSignal;
  now?: () => number; // relógio monotônico injetável (performance.now)
}

export type BudgetedModelFactory = (
  budget: import("./budget.js").BudgetController,
  signal?: AbortSignal,
) => import("@langchain/core/language_models/chat_models").BaseChatModel;

// Uso interno do decorador (feature 002): quando ctx.budget vem definido, a
// estratégia usa esse controlador em vez de criar um por maxIterations —
// assim base + críticos + regenerações dividem o mesmo orçamento do run.
export interface RunContext {
  budget?: BudgetController;
}

export interface ReasoningStrategy {
  readonly name: string;
  run(input: string, ctx?: RunContext): Promise<ReasoningResult>;
}
