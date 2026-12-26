import {
  AIMessage,
  HumanMessage,
  isAIMessage,
  isToolMessage,
  type BaseMessage,
} from "@langchain/core/messages";
import type { DynamicStructuredTool } from "@langchain/core/tools";
import { createAgent } from "langchain";

import {
  DomainError,
  ExecutionCancelledError,
  IterationLimitError,
  ModelOutputInvalidError,
  StepLimitError,
  sanitizeError,
} from "../domain/errors.js";
import { BudgetController } from "./budget.js";
import {
  strategyInputSchema,
  type BudgetedModelFactory,
  type ReasoningResult,
  type ReasoningStrategy,
  type RunContext,
  type RunStatus,
  type StrategyDeps,
} from "./contracts.js";
import { OPS_TOOL_SCHEMAS } from "./tools.js";
import { TraceCollector } from "./trace.js";

// ReAct via agente pré-construído (createAgent, pacote langchain — API atual;
// spec FR-010). O trace público é coletado das mensagens finais — nunca
// raciocínio privado do provedor.

export interface ReactStrategyDeps extends StrategyDeps {
  // Fábrica por run: cada execução cria orçamento e modelo instrumentado
  // próprios (contracts §1 — sem budget/trace compartilhados entre runs).
  makeModel: BudgetedModelFactory;
  tools: DynamicStructuredTool[];
  maxIterations: number;
}

function textOf(content: AIMessage["content"]): string {
  if (typeof content === "string") return content;
  return content
    .map((block) => (typeof block === "string" ? block : ""))
    .join("");
}

function jsonOrText(content: unknown): unknown {
  if (typeof content !== "string") return content;
  try {
    return JSON.parse(content) as unknown;
  } catch {
    return content;
  }
}

// action só após validação dos args; tool inválida/desconhecida gera
// observation de erro (via ToolMessage) sem action — contrato §2. Retorna o
// texto público da última mensagem do assistente (candidata a resposta).
export function collectMessages(messages: readonly BaseMessage[], collector: TraceCollector): string {
  let lastAssistantText = "";
  for (const message of messages) {
    if (isAIMessage(message)) {
      const content = textOf(message.content);
      const toolCalls = message.tool_calls ?? [];
      if (content.trim().length > 0) {
        if (toolCalls.length > 0) {
          collector.thought(content);
        } else {
          lastAssistantText = content;
        }
      }
      for (const toolCall of toolCalls) {
        const schema =
          OPS_TOOL_SCHEMAS[toolCall.name as keyof typeof OPS_TOOL_SCHEMAS];
        const parsed = schema?.safeParse(toolCall.args);
        if (parsed?.success) {
          collector.action(
            toolCall.id ?? `call_${toolCall.name}`,
            toolCall.name,
            parsed.data as Record<string, unknown>,
          );
        }
        // args inválidos/ferramenta desconhecida: a ToolMessage de erro vira
        // observation de erro sem action, omitindo argumentos brutos.
      }
    } else if (isToolMessage(message)) {
      collector.observation(
        message.tool_call_id,
        message.name ?? "unknown",
        message.status === "error" ? "error" : "success",
        jsonOrText(message.content),
      );
    }
  }
  return lastAssistantText;
}

export function classifyRunError(error: unknown, signal?: AbortSignal): RunStatus {
  if (signal?.aborted || error instanceof ExecutionCancelledError) {
    return "cancelled";
  }
  if (error instanceof IterationLimitError) {
    return "iteration_limit";
  }
  if (error instanceof StepLimitError) {
    return "step_limit";
  }
  if (error instanceof ModelOutputInvalidError) {
    return "failed";
  }
  if (error instanceof Error && error.name === "GraphRecursionError") {
    return "iteration_limit"; // barreira secundária, não o orçamento
  }
  return "failed";
}

export const LOCAL_FAILURE_ANSWERS: Record<RunStatus, string> = {
  completed: "",
  iteration_limit: "Execução encerrada: limite de chamadas ao modelo atingido.",
  step_limit: "Execução encerrada: limite de passos do plano atingido.",
  failed: "Execução encerrada por falha.",
  cancelled: "Execução cancelada.",
};

// Finalizador local: produz resposta factual sem chamar o modelo novamente.
export function finalizeResult(
  collector: TraceCollector,
  status: RunStatus,
  answer: string,
  startedAt: number,
  now: () => number,
  budget: BudgetController,
  error?: unknown,
): ReasoningResult {
  collector.answer(answer, status);
  const result: ReasoningResult = {
    status,
    answer,
    trace: collector.snapshot(),
    metrics: {
      llmCalls: budget.count,
      latencyMs: Math.max(0, now() - startedAt),
    },
  };
  if (status !== "completed" && error !== undefined) {
    // LangGraph pode empacotar erros de nó; em cancelamento o código público
    // permanece EXECUTION_CANCELLED.
    result.error = sanitizeError(
      status === "cancelled" && !(error instanceof DomainError)
        ? new ExecutionCancelledError()
        : error,
    );
  }
  return result;
}

export function createReactStrategy(deps: ReactStrategyDeps): ReasoningStrategy {
  const now = deps.now ?? (() => performance.now());
  return {
    name: "react",
    async run(rawInput: string, ctx?: RunContext): Promise<ReasoningResult> {
      const startedAt = now();
      const collector = new TraceCollector();
      const input = strategyInputSchema.parse(rawInput); // borda: ValidationError
      const budget = ctx?.budget ?? new BudgetController(deps.maxIterations);
      const model = deps.makeModel(budget, deps.signal);
      try {
        const agent = createAgent({ model, tools: deps.tools });
        const result = await agent.invoke(
          { messages: [new HumanMessage(input)] },
          {
            recursionLimit: Math.max(deps.maxIterations * 2, 8),
            ...(deps.signal ? { signal: deps.signal } : {}),
          },
        );
        const answerText = collectMessages(result.messages, collector);
        const answer =
          answerText.trim().length > 0
            ? answerText
            : "O modelo encerrou sem resposta textual.";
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
        collectMessagesSafe(error, collector);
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

// LangGraph pode anexar o estado parcial ao erro; ignora se ausente.
function collectMessagesSafe(error: unknown, collector: TraceCollector): void {
  const maybeMessages = (error as { messages?: BaseMessage[] })?.messages;
  if (Array.isArray(maybeMessages)) {
    collectMessages(maybeMessages, collector);
  }
}
