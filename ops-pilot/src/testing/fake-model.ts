import {
  AIMessage,
  AIMessageChunk,
  type BaseMessage,
} from "@langchain/core/messages";
import {
  BaseChatModel,
  type BaseChatModelCallOptions,
  type BindToolsInput,
} from "@langchain/core/language_models/chat_models";
import type { BaseLanguageModelInput } from "@langchain/core/language_models/base";
import { RunnableLambda, type Runnable } from "@langchain/core/runnables";
import type { SerializableSchema } from "@langchain/core/utils/standard_schema";
import type { ChatResult } from "@langchain/core/outputs";
import type { CallbackManagerForLLMRun } from "@langchain/core/callbacks/manager";
import type { ToolCall } from "@langchain/core/messages/tool";

// Modelo/transporte fake para testes determinísticos: sem rede, segredos ou
// configuração real. Respostas vêm de um roteiro (script) consumido em ordem.

export type FakeStep =
  | { kind: "message"; content: string; toolCalls?: ToolCall[] }
  | { kind: "error"; error: unknown }
  | { kind: "never" }; // nunca resolve: use com signal no invoke para cancelamento

export class FakeChatModel extends BaseChatModel<BaseChatModelCallOptions> {
  readonly calls: BaseMessage[][] = [];
  lc_namespace = ["ops-pilot", "testing"];
  private readonly steps: FakeStep[];

  constructor(steps: FakeStep[] = []) {
    super({});
    this.steps = [...steps];
  }

  _llmType(): string {
    return "fake-chat-model";
  }

  // createAgent exige bindTools; o fake ignora tools — o modelo
  // instrumentado continua sendo a mesma instância (orçamento preservado).
  bindTools(
    _tools: BindToolsInput[],
    _kwargs?: Partial<BaseChatModelCallOptions>,
  ): Runnable<
    BaseLanguageModelInput,
    AIMessageChunk,
    BaseChatModelCallOptions
  > {
    return this as unknown as Runnable<
      BaseLanguageModelInput,
      AIMessageChunk,
      BaseChatModelCallOptions
    >;
  }

  // Structured output fake: invoca o próprio modelo e valida o JSON do
  // conteúdo com o schema recebido — os roteiros usam `kind: "message"`
  // com content JSON, igual ao caminho real de extração.
  withStructuredOutput<RunOutput extends Record<string, any> = Record<string, any>>(
    outputSchema: SerializableSchema<RunOutput>,
  ): Runnable<BaseLanguageModelInput, RunOutput> {
    const schema = outputSchema as unknown as {
      parse: (value: unknown) => RunOutput;
    };
    return RunnableLambda.from(async (input: BaseLanguageModelInput) => {
      const message = await this.invoke(input);
      const content = message.content;
      const text =
        typeof content === "string"
          ? content
          : content
              .map((block) => (typeof block === "string" ? block : ""))
              .join("");
      const match = text.match(/\{[\s\S]*\}/);
      if (!match) {
        throw new Error("FakeChatModel: structured output is not JSON");
      }
      return schema.parse(JSON.parse(match[0]));
    }) as unknown as Runnable<BaseLanguageModelInput, RunOutput>;
  }

  async _generate(
    messages: BaseMessage[],
    _options: this["ParsedCallOptions"],
    _runManager?: CallbackManagerForLLMRun,
  ): Promise<ChatResult> {
    this.calls.push(messages);
    const step = this.steps.shift();
    if (!step) {
      throw new Error("FakeChatModel: scripted responses exhausted");
    }
    if (step.kind === "error") {
      throw step.error;
    }
    if (step.kind === "never") {
      return new Promise<ChatResult>(() => {});
    }
    const message = new AIMessage({
      content: step.content,
      tool_calls: step.toolCalls ?? [],
    });
    return {
      generations: [
        {
          message,
          text: typeof message.content === "string" ? message.content : "",
        },
      ],
      llmOutput: {},
    };
  }
}

// Gerador de IDs UUIDv4 determinístico para testes.
export function sequentialUuids(prefix = 1): () => string {
  let counter = 0;
  return () =>
    `00000000-0000-4000-8000-${String(prefix * 1000 + counter++).padStart(12, "0")}`;
}

// Relógio injetável determinístico (ISO UTC) para createdAt/resolvedAt.
export function fixedClock(iso = "2026-02-01T12:00:00.000Z"): () => Date {
  return () => new Date(iso);
}

// Relógio monotônico em ms para métricas (latencyMs).
export function stepClock(stepMs = 5, startMs = 0): () => number {
  let current = startMs - stepMs;
  return () => (current += stepMs);
}
