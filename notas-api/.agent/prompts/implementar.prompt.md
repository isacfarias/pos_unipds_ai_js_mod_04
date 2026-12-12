---
agent: agent
description: Implemente tarefas pendentes, uma a uma, com testes.
---

Implemente as tarefas de tasks.md da feature indicada (texto após o commando).

Resolução da pasta da feature:
- O texto após o comando é o número da feature (ex: `001`) ou o caminho da pasta.
- Se for um número, localize a pasta `specs/<NNN>-<slug>/` criada na etapa de especificação, casando pelo prefixo numérico (ex: `001` -> `specs/001-gerenciamento-tarefas/`).
- NUNCA crie uma nova pasta numerada: reutilize exatamente a pasta da especificação. Todos os artefatos da feature (spec.md, plan.md, tasks.md) vivem nessa mesma pasta.
- Se não existir pasta com aquele número ou houver mais de uma, PARE e avise antes de continuar.

Uma tarefa por vez:
1. Escolha a próxima "-[ ]" cujas dependencias já estão prontas.
2. Implemente seguindo o plan.md, as instructions e a constitution.
3. Escreva/atualize testes e rode npm run test e npm run typecheck.
4. Só marque "-[x]" quando estiver verde.
5. Pare ao conlcuir e peça revisão.

Nunca desative testes/tipos para "passar". Se a spec estiver errada, Pare e avise.
