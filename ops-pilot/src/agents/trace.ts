import type {
  ActionEvent,
  AnswerEvent,
  CritiqueEvent,
  ObservationEvent,
  PlanEvent,
  RunStatus,
  ThoughtEvent,
  TraceEvent,
} from "./contracts.js";

// Coletor por run: seq crescente a partir de 1, deduplicação por
// toolCallId/mensagem e exactly-once para o evento terminal answer.

export class TraceCollector {
  private readonly events: TraceEvent[];
  private readonly seenActions = new Set<string>();
  private readonly seenObservations = new Set<string>();
  private answered = false;

  // Eventos iniciais (ex.: trace da base num run decorado) continuam o seq.
  constructor(initialEvents: readonly TraceEvent[] = []) {
    this.events = initialEvents.map((event) => ({ ...event }));
    for (const event of this.events) {
      if (event.type === "action") this.seenActions.add(event.toolCallId);
      if (event.type === "observation") this.seenObservations.add(event.toolCallId);
    }
  }

  private push<T extends Omit<TraceEvent, "seq">>(event: T): void {
    this.events.push({
      seq: this.events.length + 1,
      ...event,
    } as unknown as TraceEvent);
  }

  thought(content: string): void {
    if (content.trim().length === 0) return;
    this.push<Omit<ThoughtEvent, "seq">>({ type: "thought", content });
  }

  action(toolCallId: string, tool: string, args: Record<string, unknown>): void {
    if (this.seenActions.has(toolCallId)) return;
    this.seenActions.add(toolCallId);
    this.push<Omit<ActionEvent, "seq">>({
      type: "action",
      toolCallId,
      tool,
      args,
    });
  }

  observation(
    toolCallId: string,
    tool: string,
    outcome: "success" | "error",
    result: unknown,
  ): void {
    if (this.seenObservations.has(toolCallId)) return;
    this.seenObservations.add(toolCallId);
    this.push<Omit<ObservationEvent, "seq">>({
      type: "observation",
      toolCallId,
      tool,
      outcome,
      result,
    });
  }

  plan(steps: string[]): void {
    this.push<Omit<PlanEvent, "seq">>({ type: "plan", steps: [...steps] });
  }

  critique(content: string, remainingSteps: string[]): void {
    this.push<Omit<CritiqueEvent, "seq">>({
      type: "critique",
      content,
      remainingSteps: [...remainingSteps],
    });
  }

  /** Somente o finalizador emite answer; chamadas extras são ignoradas. */
  answer(content: string, status: RunStatus): void {
    if (this.answered) return;
    this.answered = true;
    this.push<Omit<AnswerEvent, "seq">>({
      type: "answer",
      content,
      status,
    });
  }

  snapshot(): TraceEvent[] {
    return this.events.map((event) => ({ ...event }));
  }
}

// JSON determinístico: chaves ordenadas recursivamente, arrays na ordem dada.
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, val]) => [key, sortValue(val)]);
    return Object.fromEntries(entries);
  }
  return value;
}

// Formatter puro: seq + type + payload estável. Sem timestamps, cores ANSI,
// stack ou IDs gerados aqui — mesma entrada produz saída idêntica.
export function formatTrace(events: readonly TraceEvent[]): string {
  return events
    .map((event) => {
      const { seq, type, ...payload } = event;
      return `#${seq} ${type} ${stableStringify(payload)}`;
    })
    .join("\n");
}
