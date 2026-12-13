import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { formatTrace, stableStringify, TraceCollector } from "./trace.js";
import type { TraceEvent } from "./contracts.js";

// T016 — determinismo do trace: seq estável, correlação action/observation,
// deduplicação, exactly-once no answer e formatter sem rede/timestamps.

describe("TraceCollector", () => {
  it("emite seq crescente a partir de 1 para os seis tipos", () => {
    const c = new TraceCollector();
    c.thought("verificar alertas");
    c.action("tc-1", "list_alerts", { status: "firing" });
    c.observation("tc-1", "list_alerts", "success", { alerts: [] });
    c.plan(["passo 1"]);
    c.critique("falta 1 passo", ["passo 2"]);
    c.answer("pronto", "completed");

    const events = c.snapshot();
    assert.deepEqual(
      events.map((e) => e.type),
      ["thought", "action", "observation", "plan", "critique", "answer"],
    );
    assert.deepEqual(
      events.map((e) => e.seq),
      [1, 2, 3, 4, 5, 6],
    );
  });

  it("deduplica action e observation pelo toolCallId", () => {
    const c = new TraceCollector();
    c.action("tc-1", "list_alerts", { status: "firing" });
    c.action("tc-1", "list_alerts", { status: "firing" });
    c.observation("tc-1", "list_alerts", "success", []);
    c.observation("tc-1", "list_alerts", "success", []);
    assert.equal(c.snapshot().length, 2);
  });

  it("permite observation de erro sem action correspondente", () => {
    const c = new TraceCollector();
    c.observation("bad-1", "list_alerts", "error", "invalid args");
    const events = c.snapshot();
    assert.equal(events.length, 1);
    assert.equal(events[0].type, "observation");
    assert.equal((events[0] as { outcome: string }).outcome, "error");
  });

  it("answer é exactly-once e preserva o primeiro status", () => {
    const c = new TraceCollector();
    c.answer("fim", "completed");
    c.answer("outro", "failed");
    const events = c.snapshot();
    assert.equal(events.length, 1);
    assert.equal((events[0] as { status: string }).status, "completed");
  });

  it("ignora thought vazio", () => {
    const c = new TraceCollector();
    c.thought("   ");
    assert.equal(c.snapshot().length, 0);
  });

  it("snapshot devolve cópias — mutação não afeta o coletor", () => {
    const c = new TraceCollector();
    c.thought("x");
    const events = c.snapshot();
    (events[0] as { content: string }).content = "adulterado";
    assert.equal(
      (c.snapshot()[0] as { content: string }).content,
      "x",
    );
  });
});

describe("formatTrace e stableStringify (determinismo)", () => {
  const events: TraceEvent[] = [
    { seq: 1, type: "action", toolCallId: "t1", tool: "open_incident", args: { title: "x", service: "auth", severity: "high" } },
    { seq: 2, type: "observation", toolCallId: "t1", tool: "open_incident", outcome: "success", result: { b: 1, a: 2 } },
    { seq: 3, type: "answer", content: "ok", status: "completed" },
  ];

  it("produz saída idêntica para a mesma entrada", () => {
    assert.equal(formatTrace(events), formatTrace(events));
  });

  it("ordena chaves recursivamente e prefixa com seq + type", () => {
    const out = formatTrace(events);
    const lines = out.split("\n");
    assert.match(lines[0], /^#1 action /);
    assert.ok(lines[0].indexOf('"service"') < lines[0].indexOf('"severity"'));
    assert.equal(lines[1], '#2 observation {"outcome":"success","result":{"a":2,"b":1},"tool":"open_incident","toolCallId":"t1"}');
    assert.match(lines[2], /^#3 answer /);
  });

  it("não contém timestamps, ANSI ou campos aleatórios", () => {
    const out = formatTrace(events);
    assert.ok(!/\u001b\[/.test(out));
    assert.ok(!/timestamp|time|date|uuid/i.test(out));
  });

  it("stableStringify mantém ordem de arrays e ordena objetos aninhados", () => {
    assert.equal(
      stableStringify({ z: [{ y: 1, x: 2 }, { b: 0, a: 9 }] }),
      '{"z":[{"x":2,"y":1},{"a":9,"b":0}]}',
    );
  });
});
