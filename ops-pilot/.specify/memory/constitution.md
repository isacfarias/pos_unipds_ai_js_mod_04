# Constitution - OpsPilot

Copiloto de plantão que gerencia alertas e incidentes de produção, com agente LangChain/LangGraph sobre OpenRouter.

Princípios não negociáveis que toda spec, plano, tarefa e código seguem.
1. Camadas explícitas. MVC com Service: HTTP/CLI → Controller → Service → Model, sem pular camadas. Regras de domínio não dependem de HTTP/CLI; persistência fica na camada Model.
2. Validação na fronteira. Toda entrada externa é validada com Zod na borda HTTP/CLI antes de chegar ao domínio.
3. Erros são de domínio. Falhas previsíveis usam classes de erro próprias, traduzidas em status HTTP ou saída CLI na borda.
4. Teste é parte da tarefa. Nenhuma lógica nova entra sem testes com `node:test` via `tsx`. `npm run typecheck` e `npm test` devem permanecer verdes.
5. Segurança por padrão. Nunca commitar segredos nem ler `.env`. Variáveis de ambiente são carregadas pela opção nativa do Node.js, sem `dotenv`. `rm -f` e `git push` exigem aprovação manual; `sudo` e push forçado são proibidos.
6. Spec antes de código. Seguir `/speckit.specify` → `/speckit.plan` → `/speckit.tasks` → `/speckit.implement`, com revisão humana entre as fases. Specs devem ser versionadas no Git.
7. Pequeno e reversível. Cada tarefa cabe em um commit.

## Stack obrigatória
Node.js 22 LTS, TypeScript ESM (`"type": "module"`, `strict: true`), Zod, LangChain (`@langchain/core`, `@langchain/openai`) e LangGraph (`@langchain/langgraph`) sobre OpenRouter; testes com `node:test` via `tsx` e verificação de tipos com `tsc --noEmit`. Express é o framework HTTP do projeto quando houver interface HTTP.

**Armazenamento SQLite:** a persistência principal DEVE usar SQLite via `node:sqlite` (`DatabaseSync`), sem ORM nem driver externo, acessado pela porta de store existente (ex.: `StorePort`/`OpsStore`). O caminho do banco vem de variável de ambiente (ex.: `OPSPILOT_DB`), com `:memory:` reservado a testes. Toda query DEVE usar prepared statements — SQL concatenado é proibido. O `MemoryStore` DEVE ficar dedicado a mocks, testes e benchmarks reproduzíveis. Não DEVE haver fallback automático do banco para memória nem migração automática dos dados voláteis.

## Governance

Emendas exigem documentação e aprovação explícita; esta constituição prevalece sobre práticas divergentes. Versionamento semântico: MAJOR remove ou redefine princípios, MINOR adiciona ou expande seções, PATCH esclarece redação.

**Version**: 2.0.0 | **Ratified**: TODO(RATIFICATION_DATE) | **Last Amended**: 2026-12-26
