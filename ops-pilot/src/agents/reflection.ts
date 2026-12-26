import { HumanMessage, SystemMessage } from "@langchain/core/messages";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { z } from "zod";

import {
  DomainError,
  ExecutionCancelledError,
  ModelOutputInvalidError,
  ValidationError,
} from "../domain/errors.js";
import { BudgetController } from "./budget.js";
import {
  type BudgetedModelFactory,
  type ObservationEvent,
  type ReasoningResult,
  type ReasoningStrategy,
  type RunContext,
  type StrategyDeps,
  type TraceEvent,
} from "./contracts.js";
import {
  classifyRunError,
  finalizeResult,
  LOCAL_FAILURE_ANSWERS,
} from "./react.js";
import { stableStringify, TraceCollector } from "./trace.js";

// Decorador Reflection (contracts/reflection.md §1–4): executa a base; um
// crítico com saída estruturada {approved, feedback} avalia a resposta
// contra as observações do trace; reprovação regenera com o feedback —
// revisão textual, sem reexecutar ferramentas. Para em approved ou
// maxReflection (padrão 2) rodadas de regeneração.

export const DEFAULT_MAX_REFLECTION = 2;

// Fonte canônica: data-model.md — ReflectionVerdict.approved/.feedback.
export const reflectionVerdictSchema = z.strictObject({
  approved: z.boolean(),
  feedback: z
    .string()
    .describe("se reprovado: o que corrigir, de forma específica e acionável"),
});
export type ReflectionVerdict = z.infer<typeof reflectionVerdictSchema>;

export interface ReflectionDeps extends StrategyDeps {
  makeModel: BudgetedModelFactory;
  maxIterations: number;
  // Fonte canônica: data-model.md — ReflectionOptions.maxReflection
  // (inteiro positivo, padrão 2, conta rodadas de regeneração).
  maxReflection?: number;
}

const CRITIQUE_PROMPT =
  "Você é o crítico do OpsPilot, copiloto de plantão. Avalie se a RESPOSTA " +
  "atende ao PEDIDO do plantonista usando apenas as OBSERVAÇÕES do trace " +
  "como evidência. Reprove quando a resposta estiver incorreta, incompleta " +
  "ou sem suporte nas observações; aprove quando estiver correta e " +
  "suficiente. Responda com o veredito estruturado.";

const REGENERATE_PROMPT =
  "Você revisa respostas do OpsPilot. Reescreva a RESPOSTA ANTERIOR " +
  "corrigindo exatamente o apontado no FEEDBACK, usando apenas as " +
  "OBSERVAÇÕES como evidência e sem inventar dados. Responda somente com " +
  "a resposta revisada, em texto público.";

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((block) => (typeof block === "string" ? block : ""))
      .join("");
  }
  return "";
}

function observationsOf(trace: readonly TraceEvent[]): unknown[] {
  return trace
    .filter((event): event is ObservationEvent => event.type === "observation")
    .map((event) => event.result);
}

// Uma chamada por avaliação, contada no orçamento compartilhado do run.
// Veredito fora do schema → MODEL_OUTPUT_INVALID (mesmo código do planner).
async function critiqueAnswer(
  model: BaseChatModel,
  input: string,
  answer: string,
  trace: readonly TraceEvent[],
  signal?: AbortSignal,
): Promise<ReflectionVerdict> {
  try {
    const raw = await model
      .withStructuredOutput(reflectionVerdictSchema)
      .invoke(
        [
          new SystemMessage(CRITIQUE_PROMPT),
          new HumanMessage(
            `Pedido: ${input}\n` +
              `Observações: ${stableStringify(observationsOf(trace))}\n` +
              `Resposta: ${answer}`,
          ),
        ],
        { ...(signal ? { signal } : {}) },
      );
    const parsed = reflectionVerdictSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ModelOutputInvalidError(
        "critic verdict must be {approved: boolean, feedback: string}",
      );
    }
    return parsed.data;
  } catch (error) {
    if (error instanceof DomainError) throw error;
    throw new ModelOutputInvalidError(
      "critic verdict must be {approved: boolean, feedback: string}",
      { cause: error },
    );
  }
}

// Revisão textual da resposta: feedback + observações no contexto, sem
// executar ferramentas nem produzir novos efeitos colaterais (SC-004).
async function regenerateAnswer(
  model: BaseChatModel,
  input: string,
  previous: string,
  feedback: string,
  observations: readonly unknown[],
  signal?: AbortSignal,
): Promise<string> {
  const message = await model.invoke(
    [
      new SystemMessage(REGENERATE_PROMPT),
      new HumanMessage(
        `Pedido: ${input}\n` +
          `Observações: ${stableStringify(observations)}\n` +
          `Resposta anterior: ${previous}\n` +
          `Feedback: ${feedback}`,
      ),
    ],
    { ...(signal ? { signal } : {}) },
  );
  const text = textOf(message.content).trim();
  if (text.length === 0) {
    throw new ModelOutputInvalidError("regeneration returned an empty answer");
  }
  return text;
}

export function withReflection(
  base: ReasoningStrategy,
  deps: ReflectionDeps,
): ReasoningStrategy {
  const now = deps.now ?? (() => performance.now());
  const maxReflection = deps.maxReflection ?? DEFAULT_MAX_REFLECTION;
  if (!Number.isSafeInteger(maxReflection) || maxReflection < 1) {
    throw new ValidationError("maxReflection must be a positive safe integer");
  }

  return {
    name: base.name,
    async run(rawInput: string, ctx?: RunContext): Promise<ReasoningResult> {
      const startedAt = now();
      // Orçamento único do run decorado: base + críticos + regenerações.
      const budget = ctx?.budget ?? new BudgetController(deps.maxIterations);
      const baseResult = await base.run(rawInput, { budget });
      // Reflexão só sobre conclusão: demais status passam intactos.
      if (baseResult.status !== "completed") {
        return baseResult;
      }

      // O trace continua a partir da base; o answer terminal antigo é
      // substituído pelo resultado final do run decorado.
      const priorTrace =
        baseResult.trace.at(-1)?.type === "answer"
          ? baseResult.trace.slice(0, -1)
          : [...baseResult.trace];
      const collector = new TraceCollector(priorTrace);
      const model = deps.makeModel(budget, deps.signal);
      let answer = baseResult.answer;

      try {
        let rounds = 0;
        for (;;) {
          if (deps.signal?.aborted) throw new ExecutionCancelledError();
          const verdict = await critiqueAnswer(
            model,
            rawInput,
            answer,
            collector.snapshot(),
            deps.signal,
          );
          collector.critique(
            verdict.approved
              ? `aprovado${verdict.feedback ? `: ${verdict.feedback}` : ""}`
              : `reprovado: ${verdict.feedback}`,
            [],
          );
          if (verdict.approved || rounds >= maxReflection) break;
          answer = await regenerateAnswer(
            model,
            rawInput,
            answer,
            verdict.feedback,
            observationsOf(baseResult.trace),
            deps.signal,
          );
          rounds += 1;
        }
        return finalizeResult(
          collector,
          "completed",
          answer,
          startedAt,
          now,
          budget,
        );
      } catch (error) {
        const status = classifyRunError(error, deps.signal);
        return finalizeResult(
          collector,
          status,
          LOCAL_FAILURE_ANSWERS[status],
          startedAt,
          now,
          budget,
          error,
        );
      }
    },
  };
}
