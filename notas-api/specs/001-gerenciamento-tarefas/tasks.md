# Tarefas — Gerenciamento de Tarefas

Base: `spec.md` + `plan.md` + `specs/constitution.md`.

**Premissas adotadas** (decisões pendentes do plano, conforme propostas recomendadas — se o humano decidir diferente, revisar as tarefas afetadas antes de implementar):

- CLI como cliente fino da API HTTP (afeta tarefa 6)
- Títulos duplicados permitidos
- Listagem com ordenação de criação garantida (ordem de inserção)

## Tarefas

- [x] 1. Camada de domínio: tipos, erros e schemas
  - Criar `src/domain/task.ts` (`Task`, `TaskStatus`, `TaskNotFoundError`, sem I/O) e `src/domain/taskSchemas.ts` (`createTaskInputSchema`, `listTasksFilterSchema`, `taskIdSchema`).
  - Testes em `src/domain/taskSchemas.test.ts`: título válido no limite de 100 caracteres; rejeitar ausente, vazio, só-espaços e 101+ caracteres; filtro default `all` quando omitido; rejeitar filtro inválido; id vazio rejeitado.
  - Critério de pronto: testes de schema verdes e `npm run typecheck` verde.
  - Dependências: nenhuma.

- [x] 2. Store em memória atrás de interface
  - Criar `src/store/taskStore.ts` com interface `TaskStore` e implementação `InMemoryTaskStore` (inserir, listar com filtro de status, buscar por id, atualizar, remover), ids via `crypto.randomUUID()`.
  - Testes em `src/store/taskStore.test.ts`: inserir/recuperar, unicidade de ids, listagem por estado, ordem de inserção preservada, remoção.
  - Critério de pronto: testes verdes e `npm run typecheck` verde.
  - Dependências: 1.

- [x] 3. Service com regras de negócio
  - Criar `src/service/taskService.ts` com `createTask`, `listTasks`, `completeTask`, `removeTask` consumindo `TaskStore` por injeção.
  - Testes em `src/service/taskService.test.ts`: criação inicia em `open`; filtros `all/open/done`; complete preserva id/título; complete em `done` é idempotente (RF-14); complete/remove em id inexistente lançam `TaskNotFoundError`; removida não aparece em listagem posterior.
  - Critério de pronto: testes verdes e `npm run typecheck` verde.
  - Dependências: 2.

- [x] 4. Servidor HTTP com node:http
  - Criar `src/http/server.ts` exportando `createServer(service)`: rotas `POST /tasks`, `GET /tasks?filter=`, `POST /tasks/:id/complete`, `DELETE /tasks/:id`; validação zod na borda; tradução `VALIDATION_ERROR` -> 400, `TASK_NOT_FOUND` -> 404; formato de erro único do plano; `DELETE` retorna 204.
  - Testes em `src/http/server.test.ts`: servidor em porta efêmera (`listen(0)`) exercitado via `fetch` — status codes, corpo de erro no formato único, body inválido/ausente, filtro inválido, fluxo criar -> listar -> concluir -> remover.
  - Critério de pronto: testes verdes e `npm run typecheck` verde.
  - Dependências: 3.

- [x] 5. Bootstrap da aplicação
  - Criar `src/index.ts` ligando store -> service -> server na porta 3000 (lendo `PORT` do ambiente, default 3000).
  - Critério de pronto: `npm run dev` sobe sem erro e `GET /tasks` responde `200` com lista vazia; `npm test` e typecheck verdes.
  - Dependências: 4.

- [x] 6. CLI como cliente HTTP
  - Criar `src/cli.ts` com comandos `create <título>`, `list [all|open|done]`, `done <id>`, `remove <id>`, usando `fetch` contra `API_URL` (default `http://localhost:3000`); saída legível em stdout; erros em stderr com exit code 1; mensagem clara quando o servidor estiver fora do ar.
  - Testes em `src/cli.test.ts`: integração spawnando `tsx src/cli.ts` contra servidor de teste em porta efêmera (`API_URL`) — stdout/stderr/exit codes de cada comando, filtro default, erro de validação e não encontrada.
  - Critério de pronto: testes verdes e `npm run typecheck` verde.
  - Dependências: 5.

- [x] 7. Verificação final contra os critérios de aceite
  - Percorrer CA-1 a CA-19 da spec confirmando cobertura por teste ou verificação manual scriptada; ajustar o que faltar.
  - Critério de pronto: `npm test` e `npm run typecheck` verdes; todos os CAs cobertos; nenhuma divergência spec/plano sem registro.
  - Dependências: 6.
