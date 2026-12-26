import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

import type { ReasoningResult, ReasoningStrategy } from "../agents/contracts.js";
import { instrumentModel } from "../agents/model.js";
import type { StrategyRegistry, StrategyFactoryDeps } from "../agents/index.js";
import { MemoryStore } from "../models/memory-store.js";
import { freshFixtures } from "../seed/fixtures.js";
import { FakeChatModel, type FakeStep } from "../testing/fake-model.js";
import { createChatServer } from "./server.js";

// Integração real sobre listen(0) + fetch — zero rede externa: registry e
// modelo são fakes, `.env` nunca é lido no caminho injetado (SC-006).

function stubResult(overrides: Partial<ReasoningResult> = {}): ReasoningResult {
  return {
    status: "completed",
    answer: "resposta fake",
    trace: [
      { seq: 1, type: "answer", content: "resposta fake", status: "completed" },
    ],
    metrics: { llmCalls: 1, latencyMs: 5 },
    ...overrides,
  };
}

function stubStrategy(result: ReasoningResult): ReasoningStrategy {
  return { name: "fake", run: async () => result };
}

interface Harness {
  url: string;
  close: () => Promise<void>;
  instantiated: string[];
  observedSignal?: AbortSignal;
}

async function harness(
  overrides: {
    registry?: StrategyRegistry;
    steps?: FakeStep[];
    chatTimeoutMs?: number;
  } = {},
): Promise<Harness> {
  const instantiated: string[] = [];
  let observedSignal: AbortSignal | undefined;
  const registry: StrategyRegistry = overrides.registry ?? {
    react: (deps) => {
      observedSignal = deps.signal;
      return stubStrategy(stubResult());
    },
    fake: (deps) => {
      instantiated.push("fake");
      observedSignal = deps.signal;
      return stubStrategy(stubResult());
    },
    never: (deps) => {
      observedSignal = deps.signal;
      return {
        name: "never",
        run: () =>
          new Promise<ReasoningResult>((resolve) => {
            deps.signal?.addEventListener("abort", () =>
              resolve(stubResult({ status: "cancelled" })),
            );
          }),
      };
    },
  };
  const store = new MemoryStore();
  await store.applyFixtures(freshFixtures());
  const fake = new FakeChatModel(overrides.steps ?? []);
  const app = createChatServer({
    registry,
    store,
    makeModel: (budget, signal) => instrumentModel(fake, budget, signal),
    ...(overrides.chatTimeoutMs !== undefined
      ? { chatTimeoutMs: overrides.chatTimeoutMs }
      : {}),
  });
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    instantiated,
    get observedSignal() {
      return observedSignal;
    },
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
      }),
  };
}

const post = (url: string, body: unknown, headers?: Record<string, string>) =>
  fetch(`${url}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("POST /chat — US1 fluxo feliz", () => {
  it("200 com {status, answer, trace, metrics} da estratégia default react", async () => {
    const { url, close } = await harness();
    try {
      const res = await post(url, { message: "como está o plantão?" });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.status, "completed");
      assert.equal(body.answer, "resposta fake");
      assert.ok(Array.isArray(body.trace));
      assert.equal(body.metrics.llmCalls, 1);
    } finally {
      await close();
    }
  });

  it("strategy selecionada resolve a fake registrada", async () => {
    const { url, close, instantiated } = await harness();
    try {
      const res = await post(url, { message: "x", strategy: "fake" });
      assert.equal(res.status, 200);
      assert.deepEqual(instantiated, ["fake"]);
    } finally {
      await close();
    }
  });

  it("reflect:true decora a estratégia — critique no trace e chamadas extras", async () => {
    const { url, close } = await harness({
      registry: {
        fake: () => stubStrategy(stubResult()),
      },
      steps: [
        {
          kind: "message",
          content: JSON.stringify({ approved: true, feedback: "" }),
        },
      ],
    });
    try {
      const res = await post(url, {
        message: "x",
        strategy: "fake",
        reflect: true,
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.ok(
        body.trace.some((e: { type: string }) => e.type === "critique"),
      );
      assert.equal(body.metrics.llmCalls, 1); // só o crítico (base stub não reserva)
    } finally {
      await close();
    }
  });
});

describe("POST /chat — US2 erros tipados", () => {
  it("body inválido → 400 VALIDATION_ERROR com issues; estratégia não instanciada", async () => {
    const { url, close, instantiated } = await harness();
    try {
      for (const bad of [{ message: 42 }, {}, { message: "   " }, { message: "ok", extra: 1 }]) {
        const res = await post(url, bad);
        assert.equal(res.status, 400, JSON.stringify(bad));
        const body = await res.json();
        assert.equal(body.error.code, "VALIDATION_ERROR");
        assert.ok(Array.isArray(body.error.issues));
        assert.ok(body.error.issues.length > 0);
      }
      assert.equal(instantiated.length, 0);
    } finally {
      await close();
    }
  });

  it("JSON malformado / Content-Type errado → 400 mesmo envelope", async () => {
    const { url, close } = await harness();
    try {
      const res = await fetch(`${url}/chat`, {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: "não é json",
      });
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.error.code, "VALIDATION_ERROR");
      const res2 = await fetch(`${url}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{quebrado",
      });
      assert.equal(res2.status, 400);
    } finally {
      await close();
    }
  });

  it("strategy desconhecida → 422 STRATEGY_NOT_FOUND com o nome; reflect não muda", async () => {
    const { url, close, instantiated } = await harness();
    try {
      const res = await post(url, { message: "x", strategy: "bogus" });
      assert.equal(res.status, 422);
      const body = await res.json();
      assert.equal(body.error.code, "STRATEGY_NOT_FOUND");
      assert.match(body.error.message, /bogus/);
      const res2 = await post(url, {
        message: "x",
        strategy: "bogus",
        reflect: true,
      });
      assert.equal(res2.status, 422);
      assert.equal(instantiated.length, 0);
    } finally {
      await close();
    }
  });

  it("timeout do servidor → 504 CHAT_TIMEOUT e sinal propagado à estratégia", async () => {
    const h = await harness({ chatTimeoutMs: 50 });
    try {
      const res = await post(h.url, { message: "x", strategy: "never" });
      assert.equal(res.status, 504);
      const body = await res.json();
      assert.equal(body.error.code, "CHAT_TIMEOUT");
      // espera a propagação do abort para a fake
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal(h.observedSignal?.aborted, true);
    } finally {
      await h.close();
    }
  });
});

describe("Registry — US3 extensibilidade", () => {
  it("registry custom resolve nome novo e reflect decora — sem env/rede", async () => {
    const { url, close } = await harness({
      registry: {
        custom: () =>
          stubStrategy(stubResult({ answer: "custom answer" })),
      },
    });
    try {
      const res = await post(url, { message: "x", strategy: "custom" });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.answer, "custom answer");
      // sem OPENROUTER_* no caminho injetado: createModel nunca roda
    } finally {
      await close();
    }
  });
});
