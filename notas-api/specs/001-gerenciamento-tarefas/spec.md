# Especificação — Gerenciamento de Tarefas

## 1. Contexto/problema

O sistema precisa permitir que usuários gerenciem uma lista simples de tarefas por meio de duas interfaces: HTTP e CLI. Atualmente não há como registrar, consultar, concluir ou remover tarefas.

A solução deve oferecer um conjunto mínimo e consistente de operações para controle de tarefas, mantendo os dados apenas em memória durante a execução da aplicação. Como não haverá persistência entre reinicializações, o objetivo é suportar uso temporário e demonstrar o fluxo completo das interfaces, sem introduzir complexidade de armazenamento permanente.

## 2. User Stories

- Como usuário, quero criar uma tarefa informando um título, para registrar algo que preciso fazer.
- Como usuário, quero listar todas as tarefas, para visualizar tanto as pendentes quanto as concluídas.
- Como usuário, quero listar apenas tarefas abertas, para concentrar minha atenção no que ainda precisa ser feito.
- Como usuário, quero listar apenas tarefas concluídas, para acompanhar o que já foi finalizado.
- Como usuário, quero concluir uma tarefa, para indicar que ela foi finalizada sem removê-la do histórico em memória.
- Como usuário, quero remover uma tarefa aberta ou concluída, para descartar itens que não fazem mais sentido.
- Como usuário, quero executar as mesmas operações por HTTP ou CLI, para escolher a interface mais conveniente sem perder funcionalidade.

## 3. Requisitos funcionais

- RF-1: O sistema deve permitir criar uma tarefa informando um título, tanto via HTTP quanto via CLI.
- RF-2: Toda tarefa criada deve receber um identificador único durante o tempo de vida da aplicação.
- RF-3: Toda tarefa criada deve iniciar no estado `open`.
- RF-4: O título é obrigatório e não pode ser vazio nem conter apenas espaços em branco.
- RF-5: O título deve ter no máximo 100 caracteres.
- RF-6: O sistema deve permitir listar tarefas com os filtros `all`, `open` e `done`, tanto via HTTP quanto via CLI.
- RF-7: Quando nenhum filtro for informado na listagem, o sistema deve usar `all` como padrão.
- RF-8: O filtro `all` deve retornar todas as tarefas, independentemente do estado.
- RF-9: O filtro `open` deve retornar apenas tarefas não concluídas.
- RF-10: O filtro `done` deve retornar apenas tarefas concluídas.
- RF-11: O sistema deve rejeitar filtros de listagem diferentes de `all`, `open` e `done`.
- RF-12: O sistema deve permitir concluir uma tarefa existente a partir de seu identificador, tanto via HTTP quanto via CLI.
- RF-13: Ao concluir uma tarefa, o sistema deve alterar seu estado para `done` sem alterar seu identificador ou título.
- RF-14: A conclusão de uma tarefa já concluída deve ser idempotente: a operação deve ser aceita e a tarefa deve permanecer no estado `done`.
- RF-15: O sistema deve informar erro de tarefa não encontrada ao tentar concluir um identificador inexistente.
- RF-16: O sistema deve permitir remover uma tarefa existente a partir de seu identificador, tanto via HTTP quanto via CLI.
- RF-17: A remoção deve ser permitida para tarefas em qualquer estado (`open` ou `done`).
- RF-18: Após a remoção, a tarefa não deve aparecer em nenhuma listagem posterior.
- RF-19: O sistema deve informar erro de tarefa não encontrada ao tentar remover um identificador inexistente.
- RF-20: As interfaces HTTP e CLI devem operar sobre a mesma coleção lógica de tarefas durante a execução da aplicação.
- RF-21: As tarefas devem existir apenas em memória; ao reiniciar a aplicação, a lista deve iniciar vazia.
- RF-22: Toda entrada externa inválida deve ser rejeitada na fronteira da interface correspondente, sem alterar o estado das tarefas.
- RF-23: As respostas de erro devem permitir que o usuário diferencie pelo menos erro de validação de tarefa não encontrada.

## 4. Critérios de aceite em EARS

- CA-1: Quando um usuário criar uma tarefa com título válido via HTTP, o sistema deve registrar a tarefa no estado `open`, atribuir um identificador único e confirmar a criação.
- CA-2: Quando um usuário criar uma tarefa com título válido via CLI, o sistema deve registrar a tarefa no estado `open`, atribuir um identificador único e confirmar a criação.
- CA-3: Quando um usuário tentar criar uma tarefa sem informar título, o sistema deve rejeitar a operação com erro de validação e não deve criar nenhuma tarefa.
- CA-4: Quando um usuário tentar criar uma tarefa com título vazio ou composto apenas por espaços em branco, o sistema deve rejeitar a operação com erro de validação e não deve criar nenhuma tarefa.
- CA-5: Quando um usuário tentar criar uma tarefa com título maior que 100 caracteres, o sistema deve rejeitar a operação com erro de validação e não deve criar nenhuma tarefa.
- CA-6: Quando um usuário listar tarefas sem informar filtro, o sistema deve retornar todas as tarefas existentes.
- CA-7: Quando um usuário listar tarefas com filtro `all`, o sistema deve retornar tarefas abertas e concluídas.
- CA-8: Quando um usuário listar tarefas com filtro `open`, o sistema deve retornar somente tarefas no estado `open`.
- CA-9: Quando um usuário listar tarefas com filtro `done`, o sistema deve retornar somente tarefas no estado `done`.
- CA-10: Quando um usuário listar tarefas com filtro inválido, o sistema deve rejeitar a operação com erro de validação.
- CA-11: Quando um usuário concluir uma tarefa existente no estado `open`, o sistema deve alterar o estado da tarefa para `done` e confirmar a operação.
- CA-12: Quando um usuário concluir uma tarefa existente que já está no estado `done`, o sistema deve manter a tarefa no estado `done` e confirmar a operação sem criar efeitos adicionais.
- CA-13: Quando um usuário tentar concluir uma tarefa com identificador inexistente, o sistema deve informar que a tarefa não foi encontrada e não deve alterar nenhuma tarefa.
- CA-14: Quando um usuário remover uma tarefa existente no estado `open`, o sistema deve removê-la e confirmar a operação.
- CA-15: Quando um usuário remover uma tarefa existente no estado `done`, o sistema deve removê-la e confirmar a operação.
- CA-16: Quando uma tarefa for removida, o sistema deve omiti-la de todas as listagens posteriores.
- CA-17: Quando um usuário tentar remover uma tarefa com identificador inexistente, o sistema deve informar que a tarefa não foi encontrada e não deve alterar nenhuma tarefa.
- CA-18: Quando uma operação for executada via HTTP ou via CLI, o sistema deve aplicar o mesmo resultado funcional e as mesmas regras de validação em ambas as interfaces.
- CA-19: Quando a aplicação for reiniciada, o sistema deve iniciar com a lista de tarefas vazia.

## 5. Fora de escopo

- Persistência em banco de dados, arquivo ou qualquer armazenamento que sobreviva a reinicializações.
- Autenticação, autorização ou separação de tarefas por usuário.
- Edição do título de uma tarefa existente.
- Desfazer conclusão ou reabrir tarefas.
- Campos adicionais como descrição, prazo, prioridade, etiquetas ou responsável.
- Paginação, ordenação configurável ou busca textual.
- Interface web ou interface gráfica.
- Sincronização entre múltiplas instâncias da aplicação.
- Exclusão em lote ou conclusão em lote.

## 6. Questões em aberto

- Tarefas com títulos duplicados devem ser permitidas ou o sistema deve rejeitar títulos repetidos?
- A listagem deve ter uma ordenação garantida para o usuário, como ordem de criação, ou a ordenação pode permanecer indefinida?
- O CLI deve exigir que a aplicação HTTP esteja em execução para compartilhar a mesma coleção em memória, ou deve existir outra forma de compartilhamento durante a execução?
- O formato exato das confirmações e mensagens de erro será definido na etapa de planejamento, mantendo a distinção entre validação e tarefa não encontrada.
