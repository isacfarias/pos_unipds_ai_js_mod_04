---
agent: agent
description: Gera o plano técnico (COMO) a partir de uma spec existente.
---
Gera o PLANO TÉCNICO da feature indicada (o texto após o comando é o número ou o caminho)

Resolução da pasta da feature:
- O texto após o comando é o número da feature (ex: `001`) ou o caminho da pasta.
- Se for um número, localize a pasta `specs/<NNN>-<slug>/` criada na etapa de especificação, casando pelo prefixo numérico (ex: `001` -> `specs/001-gerenciamento-tarefas/`).
- NUNCA crie uma nova pasta numerada: reutilize exatamente a pasta da especificação. Todos os artefatos da feature (spec.md, plan.md, tasks.md) vivem nessa mesma pasta.
- Se não existir pasta com aquele número ou houver mais de uma, PARE e avise antes de continuar.

- leia a spec.md da feature e a specs/constitution.md.
- crie plan.md na mesma pasta numerada da spec, contendo:
  1. Arquitetura - camadas/arquivo criados ou alterados (http/cli -> services -> store).
  2. Modelo de dados - tipos e schemas zod.
  3. Contratos - rotas HTTP e/ou commandos de CLI, com entidades/saída.
  4. Decisões e trade-offs.
  5. Estratégia de testes (node:test)
  - Não implemente nada ainda. Aponte riscos e pontos que precisão de decisão humana.
