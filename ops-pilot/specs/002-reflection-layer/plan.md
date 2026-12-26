# Implementation Plan: Camada Reflection

**Branch**: `002-reflection-layer` | **Date**: 2026-12-21 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/002-reflection-layer/spec.md`

## Summary

Decorador `withReflection` aplicável a qualquer `ReasoningStrategy`: após um run base `completed`, um crítico com saída estruturada `{approved, feedback}` avalia a resposta contra as observações do trace; reprovação gera revisão textual com o feedback (sem reexecutar ferramentas), repetindo até aprovação ou `maxReflection` (padrão 2) rodadas. Cada avaliação vira evento `critique`; `llmCalls`/`latencyMs` somam todas as chamadas extras. A arena passa a aceitar `reflect:react` e `reflect:plan-and-execute`. Compartilhamento de orçamento via extensão retrocompatível `run(input, ctx?: { budget? })`.

## Technical Context

**Language/Version**: Node.js 22 LTS, TypeScript ESM/NodeNext strict

**Primary Dependencies**: LangChain `createAgent` (pacote `langchain` 1.6.9), `@langchain/langgraph` StateGraph, `@langchain/openai` ChatOpenAI sobre OpenRouter, Zod 4 (`z.strictObject`) — todos já presentes; nenhuma dependência nova

**Storage**: N/A — reutiliza `MemoryStore` volátil via `StorePort` (nenhuma entidade de domínio nova)

**Testing**: `node:test` via `tsx`, fakes em `src/testing/fake-model.ts` (roteiro por chamada, sem rede)

**Target Platform**: CLI local (`npm run arena`, `npm run seed`)

**Project Type**: cli / library (módulo de agentes)

**Performance Goals**: N/A — latência determinada pelo modelo; `latencyMs` agregado reportado

**Constraints**: Orçamento de `maxIterations` compartilhado por run inteiro (base + críticos + regenerações); timeout 60s por request; regeneração sem reexecução de ferramentas (sem efeitos colaterais duplicados); trace determinístico com `seq` contínuo

**Scale/Scope**: ~3 arquivos novos (`src/agents/reflection.ts` + testes), extensões pequenas em `contracts.ts`, `trace.ts`, `react.ts`, `plan-and-execute.ts`, `cli/options.ts`, `arena-controller.ts`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Princípio | Veredito |
|---|---|
| 1. Camadas Controller → Service → Model | ✅ `withReflection` vive em `src/agents/` junto às estratégias; controller da arena só instancia |
| 2. Contratos/Zod nas bordas | ✅ veredito validado por `z.strictObject` extraído do conteúdo, mesmo padrão do planner |
| 3. Testes determinísticos | ✅ fakes sem rede; critic/regeneração são roteiros do `FakeChatModel` |
| 4. Segurança | ✅ nenhum segredo novo; veredito/feedback são conteúdo público; sem vazamento de payload bruto |
| 5. Fluxo Spec Kit | ✅ artefatos sob `specs/002-reflection-layer/` |
| 6. Observabilidade/trace | ✅ eventos `critique` públicos, `seq` contínuo, sem raciocínio privado |
| 7. Armazenamento faseado | ✅ in-memory via `StorePort`; nenhuma mudança de persistência |

Nenhuma violação — sem necessidade de Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/002-reflection-layer/
├── plan.md              # This file
├── research.md          # Decisões (orçamento compartilhado, veredito, regeneração, nomes)
├── data-model.md        # ReflectionVerdict, RunContext, regras de ciclo
├── quickstart.md        # Validação offline + smoke real
├── contracts/
│   └── reflection.md    # Contrato do decorador, fluxo, estados, arena
└── checklists/
    └── requirements.md  # Checklist da spec (completo)
```

### Source Code (repository root)

```text
src/
├── agents/
│   ├── reflection.ts            # NEW — withReflection, prompt do crítico, parsing do veredito
│   ├── reflection.test.ts       # NEW — ciclos, limites, orçamento, cancelamento
│   ├── contracts.ts             # + RunContext opcional em run(input, ctx?)
│   ├── trace.ts                 # + TraceCollector(eventos iniciais)
│   ├── react.ts                 # usa ctx.budget quando fornecido
│   ├── plan-and-execute.ts      # idem
│   ├── budget.ts, model.ts, tools.ts, contracts…  # inalterados além do ctx
├── cli/
│   ├── options.ts               # + nomes reflect:* na whitelist
│   └── options.test.ts          # + casos reflect:*
├── controllers/
│   ├── arena-controller.ts      # despacha prefixo reflect: → withReflection(base)
│   └── arena-controller.test.ts # + nomes refletivos e saída
└── (services/models/seed/testing inalterados)
```

**Structure Decision**: mesma arquitetura da feature 001 — a camada de reflexão é um decorador de agentes, não uma nova camada arquitetural; wiring permanece no controller da arena.

## Phase Summary

- **Phase 0 (research.md)**: orçamento compartilhado via `run(input, ctx.budget)`; veredito por JSON + `z.strictObject` (padrão do planner, sem `withStructuredOutput`); regeneração textual sem tools; `TraceCollector(existing)` para continuar o trace; nomes `reflect:<base>` despachados no controller.
- **Phase 1 (design)**: data-model.md com `ReflectionVerdict`/`RunContext`/regras de ciclo; contracts/reflection.md com fluxo, estados e arena; quickstart.md com validação offline + smoke.

**Próximo passo**: `/speckit.tasks` para decompor em tarefas por história de usuário.
