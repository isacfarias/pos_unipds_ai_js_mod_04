import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  fetchProviderStatus,
  PROVIDER_STATUS_URLS,
  providerSchema,
  type ProviderFetch,
} from "./provider-status.js";

// Fake fetch — testes 100% sem rede (spec FR-009).

const okResponse = (body: unknown): Response =>
  new Response(JSON.stringify(body), { status: 200 });

const operational = {
  status: { indicator: "none", description: "All Systems Operational" },
};

const sequence = (steps: (() => Promise<Response>)[]) => {
  const calls: string[] = [];
  const fake: ProviderFetch = (url) => {
    calls.push(url);
    const step = steps[Math.min(calls.length - 1, steps.length - 1)];
    return step();
  };
  return { fake, calls };
};

describe("fetchProviderStatus — caminho feliz", () => {
  it("retorna linha compacta com provider, indicator e description", async () => {
    const { fake, calls } = sequence([async () => okResponse(operational)]);
    const out = await fetchProviderStatus("github", fake);
    assert.equal(out, "github: none — All Systems Operational");
    assert.deepEqual(calls, [PROVIDER_STATUS_URLS.github]);
  });

  it("consulta a URL correta por provider e repassa indicator livre", async () => {
    const { fake, calls } = sequence([
      async () =>
        okResponse({
          status: { indicator: "major", description: "Partial outage" },
        }),
    ]);
    const out = await fetchProviderStatus("cloudflare", fake);
    assert.equal(out, "cloudflare: major — Partial outage");
    assert.deepEqual(calls, [PROVIDER_STATUS_URLS.cloudflare]);
  });

  it("ignora campos extras do envelope do statuspage.io", async () => {
    const { fake } = sequence([
      async () =>
        okResponse({
          page: { id: "k6ct5magd1xd" },
          status: operational.status,
          components: [],
        }),
    ]);
    const out = await fetchProviderStatus("github", fake);
    assert.equal(out, "github: none — All Systems Operational");
  });
});

describe("fetchProviderStatus — resiliência", () => {
  it("timeout na 1ª tentativa dispara exatamente um retry", async () => {
    const timeoutError = new DOMException("timed out", "TimeoutError");
    const { fake, calls } = sequence([
      async () => {
        throw timeoutError;
      },
      async () => okResponse(operational),
    ]);
    const out = await fetchProviderStatus("github", fake);
    assert.equal(out, "github: none — All Systems Operational");
    assert.equal(calls.length, 2);
  });

  it("erro de rede (TypeError) faz retry e depois retorna erro legível", async () => {
    const { fake, calls } = sequence([
      async () => {
        throw new TypeError("fetch failed");
      },
      async () => {
        throw new TypeError("fetch failed");
      },
    ]);
    const out = await fetchProviderStatus("cloudflare", fake);
    assert.equal(out, "cloudflare status indisponível: falha de rede");
    assert.equal(calls.length, 2);
  });

  it("5xx faz retry; sucesso na 2ª tentativa retorna status", async () => {
    const { fake, calls } = sequence([
      async () => new Response("oops", { status: 503 }),
      async () => okResponse(operational),
    ]);
    const out = await fetchProviderStatus("github", fake);
    assert.equal(out, "github: none — All Systems Operational");
    assert.equal(calls.length, 2);
  });

  it("5xx nas duas tentativas retorna erro legível com HTTP status", async () => {
    const { fake, calls } = sequence([
      async () => new Response("oops", { status: 503 }),
      async () => new Response("oops", { status: 502 }),
    ]);
    const out = await fetchProviderStatus("github", fake);
    assert.equal(out, "github status indisponível: HTTP 502");
    assert.equal(calls.length, 2);
  });

  it("4xx falha imediatamente sem retry", async () => {
    const { fake, calls } = sequence([
      async () => new Response("nope", { status: 404 }),
      async () => okResponse(operational),
    ]);
    const out = await fetchProviderStatus("github", fake);
    assert.equal(out, "github status indisponível: HTTP 404");
    assert.equal(calls.length, 1);
  });

  it("JSON inválido falha imediatamente sem retry", async () => {
    const { fake, calls } = sequence([
      async () => okResponse({ unexpected: true }),
      async () => okResponse(operational),
    ]);
    const out = await fetchProviderStatus("github", fake);
    assert.equal(out, "github status indisponível: resposta inválida");
    assert.equal(calls.length, 1);
  });

  it("body não-JSON falha como resposta inválida", async () => {
    const { fake } = sequence([
      async () => new Response("<html>oops</html>", { status: 200 }),
    ]);
    const out = await fetchProviderStatus("github", fake);
    assert.equal(out, "github status indisponível: resposta inválida");
  });

  it("nunca lança exceção — resultado é sempre string", async () => {
    const { fake } = sequence([
      async () => {
        throw new Error("catastrophic");
      },
    ]);
    const out = await fetchProviderStatus("github", fake);
    assert.equal(typeof out, "string");
    assert.match(out, /^github status indisponível: /);
  });
});

describe("providerSchema", () => {
  it("aceita apenas github e cloudflare", () => {
    assert.equal(providerSchema.parse("github"), "github");
    assert.equal(providerSchema.parse("cloudflare"), "cloudflare");
    assert.throws(() => providerSchema.parse("gitlab"));
  });
});
