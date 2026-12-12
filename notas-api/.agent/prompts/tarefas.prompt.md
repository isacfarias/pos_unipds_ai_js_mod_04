---
agent: agent
description: Quebra o plano em tarefas pequenas, ordenadas e testaveis.
---

Gere o tasks.md da feature indicada (o texto após o comando é o numero ou caminho).

Resolução da pasta da feature:
- O texto após o comando é o número da feature (ex: `001`) ou o caminho da pasta.
- Se for um número, localize a pasta `specs/<NNN>-<slug>/` criada na etapa de especificação, casando pelo prefixo numérico (ex: `001` -> `specs/001-gerenciamento-tarefas/`).
- NUNCA crie uma nova pasta numerada: reutilize exatamente a pasta da especificação. Todos os artefatos da feature (spec.md, plan.md, tasks.md) vivem nessa mesma pasta.
- Se não existir pasta com aquele número ou houver mais de uma, PARE e avise antes de continuar.

- Leia spec.md e plan.md da pasta numerada da feature, mais specs/constitution.md.
- Crie tasks.md nessa mesma pasta, com uma tarefa por item no formato "- [ ] N. <título>" (N = número sequencial), ordenadas por dependência.
- Cada tarefa deve:
  - Ser pequena o suficiente para um único commit.
  - Ter critério claro de "pronto" (ex: teste x passa).
  - Declarar dependências de outras tarefas, quando houver.
- Não implemente nada.
