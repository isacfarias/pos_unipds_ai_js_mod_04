# Verificação — Gerenciamento de Tarefas

Data: 2026-12-12. `npm test` 57/57 verdes, `npm run typecheck` verde.

## Cobertura dos critérios de aceite

| CA | Evidência |
|---|---|
| CA-1 criar via HTTP | `server.test.ts` — "POST /tasks cria tarefa e retorna 201" |
| CA-2 criar via CLI | `cli.test.ts` — "create imprime tarefa criada e sai com codigo 0" |
| CA-3 criar sem título | `taskSchemas.test.ts` — "rejeita titulo ausente"; `server.test.ts` — "sem corpo retorna 400"; `cli.test.ts` — "create sem titulo falha" |
| CA-4 título vazio/só espaços | `taskSchemas.test.ts`, `server.test.ts` — "titulo invalido retorna 400" + verificação ao vivo |
| CA-5 título > 100 caracteres | `taskSchemas.test.ts` — "rejeita titulo com mais de 100 caracteres" |
| CA-6 listar sem filtro retorna todas | `server.test.ts` — "GET /tasks sem filtro"; `cli.test.ts` — "list sem filtro usa all" |
| CA-7 filtro all | `server.test.ts` e `cli.test.ts` (list sem filtro, default all) |
| CA-8 filtro open | `server.test.ts` — "filter=open"; `cli.test.ts` — "list com filtro open" |
| CA-9 filtro done | `server.test.ts` — "filter=done"; `cli.test.ts` — "list com filtro done" |
| CA-10 filtro inválido | `server.test.ts` — "filtro invalido retorna 400"; `cli.test.ts` — "filtro invalido falha" + verificação ao vivo |
| CA-11 concluir tarefa open | `taskService.test.ts`, `server.test.ts` — "complete conclui tarefa e retorna 200" |
| CA-12 concluir já done (idempotente) | `taskService.test.ts` — "idempotente"; `server.test.ts` — "ja concluida e idempotente" |
| CA-13 concluir id inexistente | `taskService.test.ts`, `server.test.ts` — 404 TASK_NOT_FOUND; `cli.test.ts` — "done com id inexistente" |
| CA-14 remover tarefa open | `taskService.test.ts` — "remove tarefa open"; `server.test.ts` — "DELETE remove e retorna 204" |
| CA-15 remover tarefa done | `taskService.test.ts` — "remove tarefa done" |
| CA-16 removida some das listagens | `server.test.ts` — DELETE + listagem vazia; `cli.test.ts` — "remove exclui tarefa e confirma" |
| CA-17 remover id inexistente | `taskService.test.ts`, `server.test.ts` — 404; `cli.test.ts` — "remove com id inexistente" |
| CA-18 paridade HTTP/CLI | Mesmas regras validadas nas duas suítes + verificação ao vivo (criar por uma interface, ler pela outra) |
| CA-19 reinício com lista vazia | Verificação ao vivo na tarefa 5: servidor recém-iniciado responde `{"tasks":[]}`; isolamento por store novo em todos os testes |

## Verificação ao vivo (RF-20, mesma coleção entre interfaces)

Executada com servidor real + CLI real em 2026-12-12:

1. Criada tarefa via HTTP → `201` com id
2. `cli list` exibiu a tarefa criada via HTTP ✔
3. Criada tarefa via CLI → confirmada em `GET /tasks` via HTTP ✔
4. Título só espaços via HTTP → `400 VALIDATION_ERROR` ✔
5. Filtro inválido via CLI → stderr `erro:` + exit 1 ✔

## Divergências registradas

- Código de erro `NOT_FOUND` para rotas inexistentes adicionado além do plano (aceito pelo humano na revisão da tarefa 4).
- Nenhuma outra divergência spec/plano.
