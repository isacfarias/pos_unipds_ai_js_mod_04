import type {
  BaseChatModel,
  BindToolsInput,
} from "@langchain/core/language_models/chat_models";
import type { BaseMessage } from "@langchain/core/messages";
import type { CallbackManagerForLLMRun } from "@langchain/core/callbacks/manager";
import type { ChatResult } from "@langchain/core/outputs";
import { ChatOpenAI } from "@langchain/openai";

import { readModelEnv } from "../config/env.js";
import {
  DomainError,
  ExecutionCancelledError,
  ModelTimeoutError,
  ModelUnavailableError,
} from "../domain/errors.js";
import type { BudgetController } from "./budget.js";

// Fábrica única de modelo (contracts §7): OpenRouter Chat Completions,
// temperature 0, retries 0, timeout 60s. Leitura lazy do ambiente — nada
// acontece no import deste módulo.

export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
export const MODEL_TIMEOUT_MS = 60_000;

export interface ModelDeps {
  budget: BudgetController;
  signal?: AbortSignal;
  env?: NodeJS.ProcessEnv; // ambiente explícito de teste; default process.env
}

export function createModel(deps: ModelDeps): ChatOpenAI {
  const config = readModelEnv(deps.env);
  const model = new ChatOpenAI({
    model: config.model,
    apiKey: config.apiKey,
    configuration: { baseURL: OPENROUTER_BASE_URL },
    temperature: 0,
    maxRetries: 0,
    timeout: MODEL_TIMEOUT_MS,
    disableStreaming: true, // agentes usariam _streamResponseChunks e
    // contornariam o orçamento — o CLI espera a resposta completa
  });
  return instrumentModel(model, deps.budget, deps.signal);
}

function looksLikeTimeoutOrAbort(error: unknown): boolean {
  if (error instanceof DOMException) {
    return error.name === "AbortError" || error.name === "TimeoutError";
  }
  if (error instanceof Error) {
    return (
      error.name === "AbortError" ||
      error.name === "TimeoutError" ||
      error.name === "APIConnectionTimeoutError" ||
      /timed? ?out|aborted/i.test(error.message)
    );
  }
  return false;
}

function mapTransportError(error: unknown, signal?: AbortSignal): DomainError {
  if (error instanceof DomainError) {
    return error;
  }
  if (signal?.aborted) {
    return new ExecutionCancelledError();
  }
  if (looksLikeTimeoutOrAbort(error)) {
    return new ModelTimeoutError(undefined, { cause: error });
  }
  return new ModelUnavailableError("model request failed", { cause: error });
}

/**
 * Instrumenta o transporte do modelo: reserva uma unidade do orçamento
 * antes de cada tentativa enviada e propaga cancelamento/timeout com
 * erros de domínio. Toda chamada (invoke, bindTools, subagentes) passa
 * por _generate — caminho único de contagem para modelos reais e fakes.
 */
const INSTRUMENTED = Symbol("ops-pilot.instrumented");

export function instrumentModel<M extends BaseChatModel>(
  model: M,
  budget: BudgetController,
  signal?: AbortSignal,
): M {
  // Idempotente por instância: bindTools que retorna `this` (ex.: fakes) não
  // pode duplicar a reserva de orçamento.
  const tagged = model as M & { [INSTRUMENTED]?: boolean };
  if (tagged[INSTRUMENTED]) return model;
  tagged[INSTRUMENTED] = true;

  // Derivações do modelo (bindTools, withStructuredOutput, subagentes)
  // clonam via withConfig — o clone sairia desinstrumentado. Embrulhamos
  // withConfig para re-instrumentar qualquer modelo derivado; a guarda
  // de idempotência evita reprocessamento.
  const originalWithConfig = model.withConfig?.bind(model);
  if (originalWithConfig) {
    (model as { withConfig: unknown }).withConfig = (config: unknown) => {
      const derived = originalWithConfig(config as never) as M;
      return typeof (derived as { _generate?: unknown })._generate === "function"
        ? instrumentModel(derived, budget, signal)
        : derived;
    };
  }

  // bindTools pode clonar o modelo (ex.: ChatOpenAI usa withConfig): o clone
  // sai desinstrumentado. Reenvolvemos o resultado para manter orçamento,
  // timeout e sinal em qualquer modelo derivado.
  const originalBindTools = model.bindTools?.bind(model);
  if (originalBindTools) {
    (model as { bindTools: unknown }).bindTools = (
      tools: BindToolsInput[],
      kwargs?: never,
    ) => instrumentModel(originalBindTools(tools, kwargs) as M, budget, signal);
  }

  const original = model._generate.bind(model) as (
    messages: BaseMessage[],
    options: unknown,
    runManager?: CallbackManagerForLLMRun,
  ) => Promise<ChatResult>;

  const originalStream = (
    model as {
      _streamResponseChunks?: (
        messages: BaseMessage[],
        options: unknown,
        runManager?: CallbackManagerForLLMRun,
      ) => AsyncGenerator<unknown>;
    }
  )._streamResponseChunks?.bind(model);

  if (originalStream) {
    // Segunda rede de segurança: se o modelo for usado via streaming,
    // a reserva continua acontecendo antes da primeira iteração.
    (model as { _streamResponseChunks: unknown })._streamResponseChunks =
      async function* (
        messages: BaseMessage[],
        options: unknown,
        runManager?: CallbackManagerForLLMRun,
      ): AsyncGenerator<unknown> {
        if (signal?.aborted) {
          throw new ExecutionCancelledError();
        }
        budget.reserve();
        try {
          const stream = originalStream(
            messages,
            signal ? { ...(options as object), signal } : options,
            runManager,
          );
          for await (const chunk of stream) {
            if (signal?.aborted) {
              throw new ExecutionCancelledError();
            }
            yield chunk;
          }
        } catch (error) {
          throw mapTransportError(error, signal);
        }
      };
  }

  (model as { _generate: unknown })._generate = async (
    messages: BaseMessage[],
    options: unknown,
    runManager?: CallbackManagerForLLMRun,
  ): Promise<ChatResult> => {
    if (signal?.aborted) {
      throw new ExecutionCancelledError();
    }
    budget.reserve(); // bloqueia antes do envio quando esgotado — não conta

    try {
      if (!signal) {
        return await original(
          messages,
          options as Parameters<typeof original>[1],
          runManager,
        );
      }
      return await new Promise<ChatResult>((resolve, reject) => {
        const onAbort = () => reject(new ExecutionCancelledError());
        signal.addEventListener("abort", onAbort, { once: true });
        const callOptions = { ...(options as object), signal };
        original(messages, callOptions, runManager).then(
          (result) => {
            signal.removeEventListener("abort", onAbort);
            resolve(result);
          },
          (error) => {
            signal.removeEventListener("abort", onAbort);
            reject(error);
          },
        );
      });
    } catch (error) {
      throw mapTransportError(error, signal);
    }
  };

  return model;
}
