# Implementation Plan: Endpoint HTTP /chat

**Branch**: `003-chat-http` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/003-chat-http/spec.md`

## Summary

Expõe `POST /chat` via Express: body `{message, strategy?, reflect?}` validado por Zod na borda; resolve a estratégia num registry central (`src/agents/index.ts`), aplicando `withReflection` quando `reflect: true`; executa com `AbortSignal` de 180s e devolve o `ReasoningResult` completo em 200. Erros tipados: 400 (issues do zod), 422 (estratégia desconhecida), 504 (timeout do servidor). Store `MemoryStore` semeado compartilhado por processo. Testes de integração sobem o app em porta efêmera com registry fake — zero rede.

## Technical Context

**Language/Version**: Node.js 22 LTS, TypeScript ESM/NodeNext strict

**Primary Dependencies**: **Express 5.3.0** (já instalado, `@types/express` 5.0.6), Zod 4 (`z.strictObject`), LangChain `createAgent` + `@langchain/langgraph` + `@langchain/openai` (existentes) — **nenhuma dependência nova**

**Storage**: `MemoryStore` volátil via `StorePort`, um por processo, semeado com `freshFixtures()` no startup

**Testing**: `node:test` via `tsx`; integração com `app.listen(0)` + fetch nativo; registry e fakes injetados — sem rede

**Target Platform**: servidor HTTP local (`npm run serve`, PORT default 3000)

**Project Type**: cli / library + **primeira interface HTTP** (Express, conforme constituição)

**Performance Goals**: N/A — latência determinada pelo modelo; `latencyMs` reportado no body

**Constraints**: timeout de servidor 180s por request via `AbortSignal`; 400/422 sem instanciar estratégia; envelope de erro `{error:{code,message,issues?}}`; nenhum endpoint além de `/chat` (+ `/health` opcional)

**Scale/Scope**: ~3 arquivos novos (`src/http/server.ts` + teste, `src/agents/index.ts`, entrypoint `src/http/serve.ts`), `UnknownStrategyError` em `errors.ts`, script `serve` no package.json

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Veredito |
|---|---|
| 1. Camadas Controller → Service → Model | ✅ `src/http/` é a camada de transporte sobre os services existentes; registry em `src/agents/` só instancia estratégias |
| 2. Contratos/Zod nas bordas | ✅ body validado por `z.strictObject`; issues propagadas no 400 |
| 3. Testes determinísticos | ✅ integração em porta efêmera com registry fake; sem rede/env |
| 4. Segurança | ✅ envelope sanitizado; sem stack/payload; `.env` só no caminho default |
| 5. Fluxo Spec Kit | ✅ artefatos sob `specs/003-chat-http/` |
| 6. Observabilidade/trace | ✅ `trace`/`metrics` do `ReasoningResult` devolvidos integralmente |
| 7. Armazenamento faseado | ✅ `MemoryStore` via `StorePort`; nenhuma mudança de persistência (sequelize/postgres permanece fase posterior) |

**Express entra como dependência de runtime pela primeira vez** — a constituição já o previa ("quando houver interface HTTP"); esta feature é essa interface. Nenhuma violação.

## Project Structure

### Documentation (this feature)

```text
specs/003-chat-http/
├── plan.md              # This file
├── research.md          # 7 decisões (Express, 400×422, timeout, 200×status, registry, store, envelope)
├── data-model.md        # ChatRequest/ChatResponse/ChatError, registry, constantes
├── quickstart.md        # Validação offline + smoke real com curl
├── contracts/
│   └── chat-api.md      # Endpoint, envelopes, status HTTP, semântica, superfície de teste
└── checklists/
    └── requirements.md  # Checklist da spec (completo)
```

### Source Code (repository root)

```text
src/
├── http/
│   ├── server.ts            # NEW — createChatServer(deps): express app, handler /chat, timeout 180s
│   ├── server.test.ts       # NEW — integração listen(0) + fetch, registry fake
│   └── serve.ts             # NEW — entrypoint: seed + listen(PORT) + aviso volátil
├── agents/
│   ├── index.ts             # NEW — createStrategyRegistry: nome → fábrica; reflect aplica withReflection
│   └── (demais inalterados)
├── domain/
│   └── errors.ts            # + UnknownStrategyError (STRATEGY_NOT_FOUND)
└── package.json             # + script "serve"
```

**Structure Decision**: `src/http/` é uma camada de transporte nova e mínima — respeita a arquitetura em camadas (não toca domínio diretamente; usa `OperationalService` + strategies). O registry vive em `src/agents/` por ser catálogo de estratégias, não HTTP.

## Phase Summary

- **Phase 0 (research.md)**: 400/422 separados por dupla validação (tipo no schema, existência no registry); timeout por AbortController de 180s reutilizando o cancelamento da feature 001; status ≠ completed → 200 com resultado completo; registry = despacho da arena como mapa injetável; um store por processo; envelope de erro único.
- **Phase 1 (design)**: data-model.md com contratos de transporte; contracts/chat-api.md com envelopes e tabela HTTP; quickstart.md com testes offline e curl.

**Próximo passo**: `/speckit.tasks` para decompor em tarefas por história de usuário.
