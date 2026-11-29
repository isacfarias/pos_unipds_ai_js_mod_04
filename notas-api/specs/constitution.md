# Constitution - Notas API

Principios não-negociaveis que toda spec, plano tarefa e código seguem.
1. Camadas explicitas. Dependências fluem http/cli -> services -> store. Dominio não faz IO.
2. Validação na fronteira. Toda entrada externa e Validada com zod antes de virar dominio.
3. Erros são de dominio. Falhas previsiveis viram classes de erro, traduzidas em status/saída na borda.
4. teste é parte da tarefa. Nenhuma logica nova entra sem testes. typecheck e test sempre verdes.
5. Segurança por padrão. Sem segredos no repo. Ações destrutivas passam por guardrails(deny list + pre-commit),
6. Spec antes de codigo. Mudanças relevantes passam por spec -> plan -> task -> implent, com revisão humana entre as fase.
7. Pequeno e reversivel. Cada tarefa cabe em um commit.

## Stack obrigatória
Node 22, Typescript ESM strict, zod, node:test via tsx, node:http
