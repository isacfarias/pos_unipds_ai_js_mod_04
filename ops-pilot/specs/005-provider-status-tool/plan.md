# Implementation Plan: Tool de status de provedores externos

**Branch**: `005-provider-status-tool` | **Date**: 2026-12-28 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/005-provider-status-tool/spec.md`

## Summary

Nova tool `check_provider_status` em `src/agents/tools.ts` que consulta a status page pública do provedor (GitHub ou Cloudflare) via API statuspage.io, retornando uma linha compacta `<provider>: <indicator> — <description>`. Resiliência: `AbortSignal.timeout(5000)` por tentativa, exatamente uma nova tentativa em falha de rede/timeout/HTTP 5xx, resposta validada por Zod, e qualquer falha final virando string de erro legível (`<provider> status indisponível: <motivo>`) — exceções nunca saem da tool. A função de fetch é injetável para testes sem rede.

## Technical Context

**Language/Version**: Node.js 22 LTS, TypeScript ESM strict

**Primary Dependencies**: `fetch` nativo (undici do Node), `AbortSignal.timeout`, Zod 4, `@langchain/core` (tools)

**Storage**: N/A — tool sem estado (consulta API externa; SQLite existente não é tocado)

**Testing**: `node:test` via `tsx`, fake fetch injetado; zero rede nos testes

**Target Platform**: Linux (servidor HTTP/CLI existente)

**Project Type**: web-service/CLI (feature é tool do agente)

**Performance Goals**: resposta em <5s por tentativa; retorno de 1 linha (contexto mínimo)

**Constraints**: sem chaves/auth; máx. 2 requisições por invocação; erro sempre como string; nenhuma exceção sai da tool

**Scale/Scope**: 1 tool nova, ~1 função de consulta com retry, schemas e testes

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **1. Camadas**: a chamada HTTP fica numa função de consulta isolada; a tool serializa e formata — services não mudam. PASS.
- **2. Validação na fronteira**: `provider` validado por Zod strict na borda da tool; payload externo validado por Zod antes do uso. PASS.
- **3. Erros de domínio**: exceção deliberada — a spec exige erro como observação (string) na saída da tool, não `DomainError`; decisão justificada pela natureza da tool (resultado é texto para o LLM). PASS com nota.
- **4. Teste é parte da tarefa**: suites com fake fetch cobrindo sucesso, timeout, 5xx, retry único, inválido e 4xx. PASS.
- **5. Segurança**: sem chaves; URL fixa pública; erro sanitizado (sem body/stack/segredos). PASS.
- **6. Spec antes de código**: segue specify + clarify. PASS.
- **7. Pequeno e reversível**: tool autocontida, um commit. PASS.
- **Stack**: nenhuma dependência nova; `fetch`/`AbortSignal` nativos. PASS.

Nenhuma violação — Complexity Tracking não necessária.

## Project Structure

### Documentation (this feature)

```text
specs/005-provider-status-tool/
├── plan.md              # This file
├── research.md          # Phase 0 output
├── data-model.md        # Phase 1 output (mínimo — 1 schema de payload)
├── quickstart.md        # Phase 1 output
├── contracts/
│   └── tools-contract.md
└── checklists/
    └── requirements.md
```

### Source Code (repository root)

```text
src/
└── agents/
    ├── provider-status.ts       # NOVO: fetchProviderStatus(provider, fetchImpl) — retry, timeout, zod
    ├── provider-status.test.ts  # NOVO: fake fetch — sucesso, timeout, 5xx, retry único, inválido, 4xx
    ├── tools.ts                 # + check_provider_status (schema, descrição 6 regras, registro)
    └── tools.test.ts            # + cobertura da tool com fetch fake via deps
```

**Structure Decision**: função de consulta em módulo próprio (`src/agents/provider-status.ts`) para manter `tools.ts` como camada de adaptação (schema+descrição+serialização) — mesma separação tools↔service já usada. A tool recebe o fetch injetável via `createOpsTools(service, deps)` — opção de deps opcional que defaulta para `fetch` global, sem quebrar assinatura existente.

## Phase 0 — Research

Ver [research.md](research.md). Decisões-chave:

1. **Módulo dedicado** `provider-status.ts` com `fetch` injetável (`ProviderFetch = (url, init) => Promise<Response>`), default `globalThis.fetch` — testes sem rede.
2. **Retry boundary**: loop `for tentativa 1..2`; só repete em `TypeError` de rede, `TimeoutError`/`AbortError` e `!res.ok && res.status >= 500`; 4xx e JSON/Zod inválido retornam erro imediato.
3. **Resultado sempre string**: sucesso `"<provider>: <indicator> — <description>"`; falha `"<provider> status indisponível: <motivo>"` com motivos curtos (`timeout após 5s`, `falha de rede`, `HTTP <status>`, `resposta inválida`).
4. **Deps em `createOpsTools`**: parâmetro opcional `deps?: { providerFetch?: ProviderFetch }` para injetar o fake; tool chama `fetchProviderStatus` diretamente (sem passar por `OperationalService` — consulta não toca o domínio/store; camada de adaptação na tool preserva princípio 1).

## Phase 1 — Design

Ver [data-model.md](data-model.md), [contracts/tools-contract.md](contracts/tools-contract.md), [quickstart.md](quickstart.md).

## Constitution Check (pós-design)

Re-verificado: erro-como-observação permanece a única exceção ao princípio 3, justificada e delimitada à saída textual da tool (o fluxo HTTP interno pode lançar normalmente). PASS.
