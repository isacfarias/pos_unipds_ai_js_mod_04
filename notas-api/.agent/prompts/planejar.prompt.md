---
mode:agent
description: Gera o plano técnico (COMO) a partir de uma spec existente.
---
Gera o PLANO TÉCNICO da feature indicada (o texto após o comando é o número ou o caminho)

- leia a spec.md da feature e a specs/constitution.md.
- crie plan.md na mesma pasta da spec, contendo:
  1. Arquitetura - camadas/arquivo criados ou alterados (http/cli -> services -> store).
  2. Modelo de dados - tipos e schemas zod.
  3. Contratos - rotas HTTP e/ou commandos de CLI, com entidades/saída.
  4. Decisões e trade-offs.
  5. Estratégia de testes (node:test)
  - Não implemente nada ainda. Aponte riscos e pontos que precisão de decisão humana.
