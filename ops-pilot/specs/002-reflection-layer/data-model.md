# Data Model: Camada Reflection (002)

Somente entidades de execução — nenhuma entidade de domínio nova (services, alerts e incidents vêm da feature 001).

## Entidades de execução

### ReflectionVerdict

Veredito estruturado do crítico, extraído do conteúdo textual do modelo e validado por `z.strictObject` na borda.

| Campo | Tipo | Regras |
|---|---|---|
| `approved` | `boolean` | Obrigatório. `true` encerra o ciclo com a resposta avaliada. |
| `feedback` | `string` | Obrigatório. Texto público; quando `approved=false`, orienta a próxima regeneração. Pode ser vazio em aprovação. |

### ReflectionOptions / dependências do decorador

| Campo | Tipo | Regras |
|---|---|---|
| `maxReflection` | `number` | Inteiro positivo; padrão `2`. Conta rodadas de regeneração, não avaliações. |
| `makeModel` | `BudgetedModelFactory` | Mesma fábrica da base — crítico e regeneração compartilham orçamento, timeout e sinal. |
| `maxIterations` | `number` | Teto de chamadas de modelo do run inteiro (base + extras). |
| `signal` | `AbortSignal?` | Cancelamento propagado a crítico e regeneração. |
| `now` | `() => number?` | Relógio injetável para `latencyMs` total. |

### RunContext (extensão do contrato comum)

| Campo | Tipo | Regras |
|---|---|---|
| `budget` | `BudgetController?` | Quando presente, a estratégia usa este controlador em vez de criar um por `maxIterations`. Arena chama `run(input)` sem ctx; decorador passa `ctx.budget`. |

### Resultado decorado (ReasoningResult composto)

| Aspecto | Regra |
|---|---|
| `status` | `completed` quando aprovado ou `maxReflection` esgotado; demais status seguem a precedência da feature 001 (`cancelled` > `failed` > `iteration_limit`/`step_limit`). |
| `answer` | Resposta aprovada ou última regenerada; em falha, resposta local factual (sem nova chamada). |
| `trace` | Eventos da base + um `critique` por avaliação do crítico + `answer` terminal. `seq` contínuo a partir do trace da base. |
| `metrics.llmCalls` | Base + críticos + regenerações (mesmo `budget.count`). |
| `metrics.latencyMs` | Tempo total do run decorado. |

## Regras de ciclo de reflexão

1. `base.run` termina com status ≠ `completed` → resultado passa intacto; nenhuma chamada extra.
2. `completed` → crítico avalia resposta × observações do trace.
3. `approved=true` → devolve a resposta avaliada; um evento `critique` registra a aprovação.
4. `approved=false` → regeneração textual (sem tools) → nova avaliação → até `approved` ou `maxReflection` regenerações.
5. Esgotamento → `completed` com a última resposta; trace mantém todas as reprovações.
6. Veredito fora do schema → `failed`/`MODEL_OUTPUT_INVALID` (a chamada enviada conta).
7. Sem orçamento para a próxima chamada → `iteration_limit` antes do envio; avaliação aprovada na última chamada permitida permanece válida.

## Nomes de estratégia

| Nome em `--strategies` | Significado |
|---|---|
| `react`, `plan-and-execute` | Execução base sem reflexão (inalterados) |
| `reflect:react` | `withReflection(react)` |
| `reflect:plan-and-execute` | `withReflection(plan-and-execute)` |
