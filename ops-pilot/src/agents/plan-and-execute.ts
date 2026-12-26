import { HumanMessage, type BaseMessage } from "@langchain/core/messages";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { DynamicStructuredTool } from "@langchain/core/tools";
import {
  Annotation,
  END,
  START,
  StateGraph,
} from "@langchain/langgraph";
import { createAgent } from "langchain";
import { z } from "zod";

import {
  ExecutionCancelledError,
  ModelOutputInvalidError,
  StepLimitError,
} from "../domain/errors.js";
import { BudgetController } from "./budget.js";
import {
  MAX_PLAN_STEPS,
  strategyInputSchema,
  type BudgetedModelFactory,
  type ReasoningResult,
  type ReasoningStrategy,
  type RunContext,
  type StrategyDeps,
} from "./contracts.js";
import { classifyRunError, collectMessages, finalizeResult } from "./react.js";
import { TraceCollector } from "./trace.js";

// Grafo planner → executor → replanner (spec FR-011, contratos §4). Um passo
// por vez, máximo de 8 cumulativos, orçamento compartilhado via modelo
// instrumentado. Validação: estrutura/combinação antes da capacidade.

interface CompletedStep {
  step: string;
  result: string;
}

const PlanAnnotation = Annotation.Root({
  input: Annotation<string>,
  remainingSteps: Annotation<string[]>({
    reducer: (_a, b) => b,
    default: () => [],
  }),
  completedSteps: Annotation<CompletedStep[]>({
    reducer: (a, b) => [...a, ...b],
    default: () => [],
  }),
  executedSteps: Annotation<number>({
    reducer: (_a, b) => b,
    default: () => 0,
  }),
  answer: Annotation<string | null>({
    reducer: (_a, b) => b,
    default: () => null,
  }),
});

type PlanGraphState = typeof PlanAnnotation.State;

const plannerOutputSchema = z.strictObject({
  steps: z.array(z.string().trim().min(1)).max(MAX_PLAN_STEPS),
});

const replannerEnvelopeSchema = z.strictObject({
  steps: z.array(z.unknown()),
  answer: z.union([z.string(), z.null()]),
});

function textContent(message: unknown): string {
  const content = (message as { content?: unknown })?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((b) => (typeof b === "string" ? b : "")).join("");
  }
  return "";
}

// Extrai e valida JSON estruturado do conteúdo público; nunca repara por
// chamada extra — saída inválida encerra como failed/MODEL_OUTPUT_INVALID.
function extractJsonObject(content: string): unknown {
  const match = content.match(/\{[\s\S]*\}/);
  if (!match) {
    throw new ModelOutputInvalidError("model response is not a JSON object");
  }
  try {
    return JSON.parse(match[0]);
  } catch (error) {
    throw new ModelOutputInvalidError("model response is not valid JSON", {
      cause: error,
    });
  }
}

function parsePlan(content: string): string[] {
  const parsed = plannerOutputSchema.safeParse(extractJsonObject(content));
  if (!parsed.success) {
    throw new ModelOutputInvalidError(
      "planner output must be {steps: string[0..8]}",
    );
  }
  return parsed.data.steps;
}

function parseReplan(
  content: string,
  executedSteps: number,
): { steps: string[]; answer: string | null } {
  // 1) Estrutura e 2) combinação antes de 3) capacidade dinâmica.
  const envelope = replannerEnvelopeSchema.safeParse(extractJsonObject(content));
  if (!envelope.success) {
    throw new ModelOutputInvalidError(
      "replanner output must be {steps: array, answer: string|null}",
    );
  }
  const steps = envelope.data.steps;
  const answer = envelope.data.answer;

  const validSteps =
    Array.isArray(steps) &&
    steps.every(
      (step) => typeof step === "string" && step.trim().length > 0,
    );
  const combinationValid =
    (validSteps && steps.length > 0 && answer === null) ||
    (validSteps && steps.length === 0 && typeof answer === "string" && answer.trim().length > 0);
  if (!validSteps || !combinationValid) {
    throw new ModelOutputInvalidError(
      "replanner output requires steps>0 with answer=null or steps=0 with non-empty answer",
    );
  }

  const stepList = steps as string[];
  // 4) Trabalho adicional válido após 8 passos: step_limit antes da capacidade.
  if (stepList.length > 0 && executedSteps >= MAX_PLAN_STEPS) {
    throw new StepLimitError(MAX_PLAN_STEPS);
  }
  // 5) Exceder capacidade restante antes de 8 passos: saída inválida.
  if (stepList.length > MAX_PLAN_STEPS - executedSteps) {
    throw new ModelOutputInvalidError(
      `replanner steps exceed remaining capacity (${MAX_PLAN_STEPS - executedSteps})`,
    );
  }
  return { steps: stepList, answer };
}

export interface PlanExecuteDeps extends StrategyDeps {
  makeModel: BudgetedModelFactory;
  tools: DynamicStructuredTool[];
  maxIterations: number;
  // false desativa o replanner: executor encadeia passos até esgotar o
  // plano e a resposta é o resumo do último passo (uso do bench --no-replanner).
  replanner?: boolean;
}

const PLANNER_PROMPT = `Você é o planner do OpsPilot, copiloto de plantão. Crie um plano com no máximo ${MAX_PLAN_STEPS} passos curtos para atender ao pedido usando as ferramentas: list_alerts(status), open_incident(title, service, severity), resolve_incident(id). Responda SOMENTE com um objeto JSON {"steps": ["passo 1", "passo 2"]} ou {"steps": []} se nenhuma ação for necessária.`;

const EXECUTOR_PROMPT = (input: string, step: string) =>
  `Você é o executor do OpsPilot. Pedido do plantonista: "${input}". Execute APENAS o próximo passo do plano usando as ferramentas disponíveis e responda com um resumo público e factual do resultado. Passo: ${step}`;

const REPLANNER_PROMPT = (
  input: string,
  completed: CompletedStep[],
  remaining: string[],
  executedSteps: number,
) => `Você é o replanner do OpsPilot. Pedido: "${input}". Passos concluídos (${executedSteps}/${MAX_PLAN_STEPS}): ${JSON.stringify(completed)}. Pendências anteriores: ${JSON.stringify(remaining)}. Revise o plano e responda SOMENTE com JSON: {"steps": [...], "answer": null} para continuar, ou {"steps": [], "answer": "resposta final pública"} para encerrar. Respeite a capacidade restante de ${MAX_PLAN_STEPS - executedSteps} passos.`;

export function createPlanAndExecuteStrategy(
  deps: PlanExecuteDeps,
): ReasoningStrategy {
  const now = deps.now ?? (() => performance.now());

  const checkCancelled = () => {
    if (deps.signal?.aborted) {
      throw new ExecutionCancelledError();
    }
  };

  const nodes = (collector: TraceCollector, model: BaseChatModel) => ({
    planner: async (state: PlanGraphState) => {
      checkCancelled();
      const message = await model.invoke(
        [
          new HumanMessage(PLANNER_PROMPT),
          new HumanMessage(`Pedido do plantonista: "${state.input}"`),
        ],
        { ...(deps.signal ? { signal: deps.signal } : {}) },
      );
      const steps = parsePlan(textContent(message));
      collector.plan(steps);
      return { remainingSteps: steps };
    },

    executor: async (state: PlanGraphState) => {
      checkCancelled();
      const step = state.remainingSteps[0];
      if (!step) return {};
      const agent = createAgent({ model, tools: deps.tools });
      const result = await agent.invoke(
        { messages: [new HumanMessage(EXECUTOR_PROMPT(state.input, step))] },
        {
          recursionLimit: Math.max(deps.maxIterations * 2, 8),
          ...(deps.signal ? { signal: deps.signal } : {}),
        },
      );
      const summary = collectPublicStepTrace(result.messages, collector);
      return {
        completedSteps: [
          { step, result: summary || "passo concluído sem resumo" },
        ],
        executedSteps: state.executedSteps + 1,
        remainingSteps: state.remainingSteps.slice(1),
      };
    },

    replanner: async (state: PlanGraphState) => {
      checkCancelled();
      const message = await model.invoke(
        [
          new HumanMessage(
            REPLANNER_PROMPT(
              state.input,
              state.completedSteps,
              state.remainingSteps,
              state.executedSteps,
            ),
          ),
        ],
        { ...(deps.signal ? { signal: deps.signal } : {}) },
      );
      const parsed = parseReplan(textContent(message), state.executedSteps);
      collector.critique(
        parsed.answer ?? `${parsed.steps.length} passo(s) pendente(s)`,
        parsed.steps,
      );
      return parsed.steps.length === 0
        ? { answer: parsed.answer, remainingSteps: [] }
        : { remainingSteps: parsed.steps };
    },
  });

  return {
    name: "plan-and-execute",
    async run(rawInput: string, ctx?: RunContext): Promise<ReasoningResult> {
      const startedAt = now();
      const collector = new TraceCollector();
      const input = strategyInputSchema.parse(rawInput);
      const budget = ctx?.budget ?? new BudgetController(deps.maxIterations);
      const model = deps.makeModel(budget, deps.signal);
      const graphNodes = nodes(collector, model);
      const useReplanner = deps.replanner !== false;
      const builder = new StateGraph(PlanAnnotation)
        .addNode("planner", graphNodes.planner)
        .addNode("executor", graphNodes.executor)
        .addEdge(START, "planner")
        .addConditionalEdges(
          "planner",
          (state: PlanGraphState) =>
            state.remainingSteps.length === 0 ? "end" : "executor",
          { executor: "executor", end: END },
        );
      const graph = (
        useReplanner
          ? builder
              .addNode("replanner", graphNodes.replanner)
              .addEdge("executor", "replanner")
              .addConditionalEdges(
                "replanner",
                (state: PlanGraphState) =>
                  state.answer !== null || state.remainingSteps.length === 0
                    ? "end"
                    : "executor",
                { executor: "executor", end: END },
              )
          : builder.addConditionalEdges(
              "executor",
              (state: PlanGraphState) =>
                state.remainingSteps.length === 0 ? "end" : "executor",
              { executor: "executor", end: END },
            )
      ).compile();

      try {
        const final = await graph.invoke(
          { input, remainingSteps: [], completedSteps: [], executedSteps: 0, answer: null },
          { ...(deps.signal ? { signal: deps.signal } : {}) },
        );
        const answer =
          typeof final.answer === "string" && final.answer.trim().length > 0
            ? final.answer
            : (final.completedSteps.at(-1)?.result ??
              "Plano encerrado sem ações necessárias.");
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
        const localAnswer =
          status === "step_limit"
            ? "Execução encerrada: limite de 8 passos do plano atingido."
            : status === "iteration_limit"
              ? "Execução encerrada: limite de chamadas ao modelo atingido."
              : status === "cancelled"
                ? "Execução cancelada."
                : "Execução encerrada por falha.";
        return finalizeResult(
          collector,
          status,
          localAnswer,
          startedAt,
          now,
          budget,
          error,
        );
      }
    },
  };
}

// Reuso do mapeamento público de mensagens para o trace compartilhado.
function collectPublicStepTrace(
  messages: readonly BaseMessage[],
  collector: TraceCollector,
): string {
  return collectMessages(messages, collector);
}
