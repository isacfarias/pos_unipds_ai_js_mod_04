# Plano Técnico — Gerenciamento de Tarefas

Base: `specs/001-gerenciamento-tarefas/spec.md` + `specs/constitution.md`.
Nada aqui foi implementado ainda. Os pontos marcados com **[DECISÃO PENDENTE]** precisam de validação humana antes da fase de implementação.

## 1. Arquitetura

Camadas e arquivos (novos, já que `src/` está vazio), respeitando o fluxo de dependências `http/cli -> service -> store`:

```
src/
  domain/
    task.ts            — tipo Task, TaskStatus, erros de domínio (sem I/O)
    taskSchemas.ts     — schemas zod compartilhados (sem I/O)
  store/
    taskStore.ts       — interface TaskStore + InMemoryTaskStore
  service/
    taskService.ts     — regras de negócio: create, list, complete, remove
  http/
    server.ts          — createServer com node:http: roteamento, parse de body, tradução de erros
  cli.ts               — ponto de entrada CLI
  index.ts             — bootstrap: instancia store -> service -> server e sobe na porta 3000
```

### Como o CLI compartilha a mesma coleção em memória (RF-20)

**[DECISÃO PENDENTE — crítico, validar antes de implementar]**

Opção recomendada: **o CLI é um cliente fino da API HTTP** (usa `fetch` global do Node 22 contra `http://localhost:3000`). Justificativa:

- É a única forma simples de HTTP e CLI operarem sobre a mesma coleção em memória (RF-20), já que cada execução do CLI é um processo separado e memória não atravessa processos.
- Reutiliza automaticamente toda a validação e regras já exercidas pelo servidor; zero duplicação de lógica no CLI.
- Trade-off: o CLI só funciona com o servidor no ar; mensagem de erro clara quando a conexão falhar ("servidor não está rodando?").

Tensão com a constitution: a regra de camadas `http/cli -> services -> store` é respeitada **dentro do processo do servidor**; o CLI vira uma aplicação cliente, não uma camada acima de `service`. A alternativa que seguiria a leitura estrita — CLI chamando `service` diretamente — cria uma coleção em memória separada por processo e **viola o RF-20** (tarefa criada via HTTP não apareceria no CLI e vice-versa). Por isso a opção cliente é a recomendada, mas exige aval humano.

## 2. Modelo de dados

```ts
// domain/task.ts — sem I/O
type TaskStatus = "open" | "done";

interface Task {
  id: string;        // crypto.randomUUID()
  title: string;     // já trimado
  status: TaskStatus;
}

// Erros de domínio (classes próprias, traduzidas na borda)
class TaskNotFoundError extends Error {}
```

```ts
// domain/taskSchemas.ts — validação na fronteira
createTaskInputSchema = z.object({
  title: z.string().trim().min(1).max(100),
});

listTasksFilterSchema = z.enum(["all", "open", "done"]).default("all");

taskIdSchema = z.string().trim().min(1);
```

Observações:

- O `trim` do schema garante que título só de espaços é rejeitado (RF-4) e que o valor persistido já vai normalizado.
- Sem `createdAt` ou campos extras: fora de escopo na spec. A ordenação por criação (ver decisões) é garantida pela ordem de inserção do array em memória, sem precisar de timestamp.
- IDs desconhecidos não são erro de validação: qualquer string não vazia é aceita na fronteira e vira `TaskNotFoundError` no service (RF-15/RF-19), mantendo a distinção exigida pelo RF-23.

## 3. Contratos

### HTTP (node:http, porta 3000)

| Método/rota | Entrada | Sucesso | Erros |
|---|---|---|---|
| `POST /tasks` | body JSON `{"title": "string"}` | `201` + `{"id","title","status"}` | `400` validação |
| `GET /tasks?filter=all\|open\|done` | query `filter` opcional (default `all`) | `200` + `{"tasks": [...]}` | `400` filtro inválido |
| `POST /tasks/:id/complete` | — | `200` + `{"id","title","status":"done"}` | `404` não encontrada |
| `DELETE /tasks/:id` | — | `204` sem corpo | `404` não encontrada |

Formato de erro único:

```json
{ "error": { "code": "VALIDATION_ERROR" | "TASK_NOT_FOUND" | "INTERNAL_ERROR", "message": "texto legível" } }
```

- `VALIDATION_ERROR` → 400 (inclui body malformado/ausente no POST).
- `TASK_NOT_FOUND` → 404.
- `POST /tasks/:id/complete` em tarefa já `done` retorna `200` com a tarefa (idempotente, RF-14) — sem erro.

### CLI (proposto como cliente HTTP — depende da decisão pendente)

```
npm run cli -- create "Comprar leite"     → imprime a tarefa criada (id, status, título)
npm run cli -- list [all|open|done]       → uma tarefa por linha: [status] id — título
npm run cli -- done <id>                  → imprime a tarefa concluída
npm run cli -- remove <id>                → confirmação simples ("tarefa removida")
```

- Sem filtro em `list` → comportamento de `all` (RF-7).
- Erros de validação e não encontrada vão para `stderr` com exit code `1`; sucesso sai em `stdout` com exit code `0`.
- Falha de conexão com o servidor: mensagem clara em `stderr` orientando a subir a API (`npm run dev`).

## 4. Decisões e trade-offs

1. **[DECISÃO PENDENTE]** CLI como cliente HTTP (recomendado) vs CLI acoplado ao service — ver seção 1. Impacta arquitetura inteira.
2. **[DECISÃO PENDENTE]** Títulos duplicados: **proposta — permitir**. Nada na spec proíbe, todo apps reais permitem, e rejeitar duplicados exigiria regra adicional de unicidade sem benefício claro para o escopo. Se o humano decidir proibir, vira um erro de validação/negócio extra no service + testes.
3. **[DECISÃO PENDENTE]** Ordenação da listagem: **proposta — ordem de criação garantida** (ordem de inserção). Custo zero em memória e torna saída e testes determinísticos. A spec permite deixar indefinido, mas determinismo aqui é praticamente gratuito.
4. `POST /tasks/:id/complete` em vez de `PATCH /tasks/:id`: sem framework, rotas explícitas por ação são mais simples de rotear com `node:http` puro e expressam melhor a única transição de estado existente. Trade-off: menos RESTful "puro", irrelevante para o escopo.
5. `DELETE` retorna `204` sem corpo: simples e suficiente; a confirmação textual é responsabilidade do CLI.
6. Sem timestamps: ordenação por inserção cobre a necessidade; menos campos, menos superficie de teste.
7. Um único formato de erro JSON na HTTP: facilita o CLI diferenciar validação de não encontrada (RF-23) apenas inspecionando `error.code`.

## 5. Estratégia de testes (node:test + tsx)

Testes nascem junto com cada camada, dentro de `src/` com sufixo `.test.ts`:

- **domain** (`taskSchemas.test.ts`): título válido no limite exato de 100 caracteres; rejeitar vazio, só-espaços, 101+ caracteres, campo ausente; filtro default `all` quando omitido; rejeitar filtro inválido.
- **store** (`taskStore.test.ts`): inserir/recuperar/listar por estado/remover; unicidade de ids; listagem preserva ordem de inserção (se decisão 3 for aceita).
- **service** (`taskService.test.ts`): criar inicia em `open`; filtros `all/open/done`; complete altera estado e preserva id/título; complete em `done` é idempotente; complete/remove em id inexistente lançam `TaskNotFoundError`; remove impede listagem posterior.
- **http** (`server.test.ts`): sobe o servidor em porta efêmera (`listen(0)`) dentro do próprio teste e usa `fetch`: status codes (201/200/204/400/404), corpo de erro no formato único, body inválido/ausente no POST, filtro inválido, fluxo ponta a ponta criar → listar → concluir → remover.
- **cli** (`cli.test.ts`): depende da decisão pendente. Se cliente HTTP: teste de integração spawnando `tsx src/cli.ts` com `API_URL` apontando para servidor de teste em porta efêmera — verificar stdout, stderr e exit codes. Trade-off: teste mais lento/frágil; alternativa é testar só o parsing de argumentos e cobrir o resto via testes HTTP. **Proposta: fazer o de integração**, pois é a única garantia do CA-2/CA-18.
- Reinício com lista vazia (CA-19) é verificado trivialmente pelo isolamento dos testes (cada teste cria store novo); não precisa de teste dedicado de processo.

Meta: `npm test` e `npm run typecheck` verdes a cada tarefa/commit, conforme constitution.

## 6. Riscos e pontos que precisam de decisão humana

| # | Ponto | Impacto se mudar |
|---|---|---|
| 1 | CLI como cliente HTTP (seção 1) | Reescreve `cli.ts` e os testes de CLI; muda a leitura da regra de camadas |
| 2 | Duplicados permitidos | +1 regra de negócio, +1 erro de domínio/validação, +testes |
| 3 | Ordenação garantida por criação | Praticamente nulo se mantida; remover exigiria afrouxar asserts dos testes |
| 4 | Nomes exatos dos comandos/rotas e formato das mensagens | Baixo, mas mexer depois quebra contrato e testes de borda |
| 5 | Risco: usuário rodar CLI sem servidor no ar | Mitigado com mensagem de erro clara; inerente à arquitetura cliente |
