# OpsPilot

Copiloto de plantão que gerencia alertas e incidentes de produção. A API é um agente LangChain/LangGraph sobre OpenRouter.

## Stack
- Node.js 22 LTS, TypeScript ESM (`"type": "module"`, `strict: true`).
- Zod para validação nas fronteiras HTTP/CLI.
- Testes com `node:test` via `tsx`.
- Express e PostgreSQL (pacote `postgres`).

## Comandos (package.json)
- `npm run dev`: `tsx --env-file-if-exists=.env src/index.ts`
- `npm run arena`: `tsx --env-file-if-exists=.env src/arena.ts`
- `npm run bench`: `tsx --env-file-if-exists=.env src/bench.ts`
- `npm test`: `node --env-file-if-exists=.env --import tsx --test "src/**/*.test.ts"`
- `npm run typecheck`: `tsc --noEmit`

## Convenções
- MVC com Service: Controller → Service → Model, sem pular camadas.
- Validar toda entrada externa com Zod na borda.
- Erros de domínio são classes próprias, traduzidas na borda HTTP/CLI.
- Lógica nova deve vir acompanhada de teste.
- Manter `npm run typecheck` e `npm test` verdes.
- Nunca commitar segredos nem ler `.env`.

## Fluxo
- Seguir o fluxo do Spec Kit: `/speckit.specify` → `/speckit.plan` → `/speckit.tasks` → `/speckit.implement`.
- Versionar as specs no Git.
- `rm -f` e `git push` exigem aprovação manual; `sudo` e push forçado são proibidos.
