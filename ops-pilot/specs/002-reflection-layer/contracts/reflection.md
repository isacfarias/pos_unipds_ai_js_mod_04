# Contrato: Camada Reflection

Extensão dos contratos `specs/001-reasoning-core/contracts/reasoning-and-cli.md`. Tudo o que não é mencionado aqui herda da feature 001 (erros, timeouts, cancelamento, exit codes, isolamento de arena).

## 1. Interface pública

```ts
withReflection(
  base: ReasoningStrategy,
  deps: {
    makeModel: BudgetedModelFactory;
    maxIterations: number;   // orçamento total do run decorado
    maxReflection?: number;  // padrão 2 — rodadas de regeneração
    signal?: AbortSignal;
    now?: () => number;
  },
): ReasoningStrategy
```

O resultado implementa `ReasoningStrategy` (`run(input) → ReasoningResult`). `run` ganha parâmetro interno opcional `ctx?: { budget?: BudgetController }` — uso interno do decorador para compartilhar orçamento; consumidores externos chamam `run(input)`.

## 2. Fluxo do run decorado

```
run(input):
  budget = ctx.budget ?? BudgetController(maxIterations)
  base = strategy.run(input, { budget })
  if base.status !== "completed" → devolve base intacto
  loop até approved OU maxReflection regenerações:
    verdict = crítico(resposta, observações do trace)
    trace += critique(veredito/feedback)
    if verdict.approved → devolve resposta avaliada (completed)
    resposta = regenerar(input, resposta, feedback, observações)
  devolve última resposta (completed)
```

## 3. Crítico

- Uma chamada de modelo por avaliação, via transporte instrumentado (conta no orçamento compartilhado).
- Saída: JSON estrito `{approved: boolean, feedback: string}` extraído do conteúdo e validado por `z.strictObject`.
- Fora do schema → `failed` com `error.code=MODEL_OUTPUT_INVALID`; a tentativa enviada conta em `llmCalls`.
- Avalia: se a resposta atende o pedido usando as **observações** do trace (não o raciocínio privado).

## 4. Regeneração

- Uma chamada de modelo por rodada — revisão **textual** da resposta.
- Contexto: input original, resposta anterior, feedback do crítico e observações serializadas.
- **Nunca** executa ferramentas nem muta o store (SC-004: mutações do store idênticas às do run base).

## 5. Trace

- Um evento `critique` por avaliação: `content` = veredito público (feedback ou nota de aprovação), `remainingSteps: []`.
- `seq` continua a partir do trace da base (determinístico, sem timestamps).
- O evento terminal `answer` reflete a resposta devolvida (aprovada ou última regenerada).

## 6. Métricas

- `llmCalls` = chamadas enviadas da base + críticos + regenerações (`budget.count` compartilhado).
- `latencyMs` = tempo total do run decorado (início antes de `base.run`, fim após última chamada ou término).

## 7. Estados e precedência

| Situação | Resultado |
|---|---|
| Base ≠ `completed` | Resultado da base passa intacto (sem chamadas extras) |
| `approved` na avaliação | `completed` com resposta avaliada |
| `maxReflection` esgotado | `completed` com última regeneração; reprovações visíveis no trace |
| Veredito/regeneração malformada | `failed` + `MODEL_OUTPUT_INVALID` |
| Próxima chamada excede orçamento | `iteration_limit`, sem envio |
| Timeout (60s) em chamada extra | `failed` + `MODEL_TIMEOUT`, tentativa conta |
| Cancelamento a qualquer ponto | `cancelled`, sem novas rodadas, sem rollback |

Avaliação aprovada na última chamada permitida pelo orçamento continua válida (mesma regra da feature 001).

## 8. Arena

- `--strategies` aceita: `react`, `plan-and-execute`, `reflect:react`, `reflect:plan-and-execute`.
- Variantes `reflect:*` executam com store próprio semeado, orçamento isolado por estratégia e mesma formatação de saída (nome exibido é o nome solicitado).
- Exit codes inalterados: 0/1/2/130.
