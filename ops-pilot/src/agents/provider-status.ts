import { z } from "zod";

// Consulta à status page pública (statuspage.io, sem chaves) — spec 005.
// Resultado é sempre uma string: a linha compacta de status ou um erro
// legível. Erro é observação para o agente — nunca sai como exceção.

export const providerSchema = z.enum(["github", "cloudflare"]);
export type Provider = z.infer<typeof providerSchema>;

export type ProviderFetch = (
  url: string,
  init?: RequestInit,
) => Promise<Response>;

export const PROVIDER_STATUS_URLS: Record<Provider, string> = {
  github: "https://www.githubstatus.com/api/v2/status.json",
  cloudflare: "https://www.cloudflarestatus.com/api/v2/status.json",
};

// Envelope não-strict: statuspage.io pode adicionar campos; indicator é livre.
const providerStatusResponseSchema = z.object({
  status: z.object({
    indicator: z.string(),
    description: z.string(),
  }),
});

const TIMEOUT_MS = 5000;
const MAX_ATTEMPTS = 2;

function reasonFor(error: unknown): { retryable: boolean; reason: string } {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      return { retryable: true, reason: `timeout após ${TIMEOUT_MS / 1000}s` };
    }
    if (error.name === "UpstreamError") {
      return { retryable: true, reason: error.message };
    }
    if (error instanceof TypeError) {
      return { retryable: true, reason: "falha de rede" };
    }
    if (error instanceof z.ZodError || error instanceof SyntaxError) {
      return { retryable: false, reason: "resposta inválida" };
    }
  }
  return { retryable: false, reason: "resposta inválida" };
}

class UpstreamError extends Error {
  constructor(status: number) {
    super(`HTTP ${status}`);
    this.name = "UpstreamError";
  }
}

export async function fetchProviderStatus(
  provider: Provider,
  fetchImpl: ProviderFetch = fetch,
): Promise<string> {
  const url = PROVIDER_STATUS_URLS[provider];
  let lastReason = "falha de rede";

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await fetchImpl(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status >= 500) {
        throw new UpstreamError(response.status);
      }
      if (!response.ok) {
        return `${provider} status indisponível: HTTP ${response.status}`;
      }
      const { status } = providerStatusResponseSchema.parse(
        await response.json(),
      );
      return `${provider}: ${status.indicator} — ${status.description}`;
    } catch (error) {
      const { retryable, reason } = reasonFor(error);
      lastReason = reason;
      if (!retryable || attempt === MAX_ATTEMPTS) {
        return `${provider} status indisponível: ${lastReason}`;
      }
    }
  }
  return `${provider} status indisponível: ${lastReason}`;
}
