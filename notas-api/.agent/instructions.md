# Instruções do Projeto — notas-api

## Stack
- Node.js 22 LTS, TypeScript ESM (`"type": "module"`, `strict: true`).
- Zod para validação na fronteira (HTTP/CLI).
- Testes com `node:test` via `tsx`.
- Sem framework HTTP (`node:http` nativo propositalmente).

## Comandos
- `npm run dev`: `tsx src/index.ts` (API em `http://localhost:3000`)
- `npm run cli`: `tsx src/cli.ts`
- `npm test`: `node --import tsx --test "src/**/*.test.ts"`
- `npm run typecheck`: `tsc --noEmit`

## Estrutura
- `src/domain/`: tipos e schemas Zod (sem I/O).
- `src/store/`: persistência in-memory atrás de interface.
- `src/service/`: regras de negócio.
- `src/http/`: servidor e rotas HTTP (`node:http`).
- `src/cli.ts`: ponto de entrada CLI.
- `specs/`: especificações, planos e tarefas (spec-driven).

## Convenções
- Camadas não pulam: `http`/`cli` -> `service` -> `store`.
- Entrada externa sempre validada com Zod na borda.
- Erros de domínio são classes próprias traduzidas na borda (HTTP/CLI).
- Lógica nova nasce acompanhada de teste.
- `npm run typecheck` e `npm test` sempre verdes.
- Nunca commitar segredos (secrets) nem ler `.env`.

## Fluxo de trabalho
- `/especificar` -> `/planejar` -> tarefas -> `/implementar`, com revisão humana entre as fases.
- Artefatos salvos em `specs/`.
