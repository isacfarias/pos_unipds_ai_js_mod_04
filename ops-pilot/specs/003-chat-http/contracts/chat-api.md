# Contrato: HTTP API /chat

Extensão de superfície — todo o comportamento de execução herda das features 001 (estratégias, orçamento, erros, cancelamento) e 002 (reflexão). Este contrato cobre apenas transporte HTTP.

## 1. Endpoint

```
POST /chat
Content-Type: application/json
```

### Request

```json
{
  "message": "como está o plantão?",
  "strategy": "react",            // opcional, default "react"
  "reflect": false                 // opcional, default false
}
```

Validação por `z.strictObject` na borda: `message` (string trim 1–10.000), `strategy` (string), `reflect` (boolean). Campos extras → 400.

### Response 200 — qualquer run terminado

```json
{
  "status": "completed",
  "answer": "…",
  "trace": [{"seq": 1, "type": "action", "…": "…"}],
  "metrics": {"llmCalls": 2, "latencyMs": 5748.12},
  "error": {"code": "MODEL_TIMEOUT", "message": "…"} // só quando status ≠ completed
}
```

### Erros — envelope único `{error: {code, message, issues?}}`

| HTTP | code | Quando |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Body fora do schema, JSON malformado, Content-Type não-JSON — `issues[]` com campo+motivo |
| 422 | `STRATEGY_NOT_FOUND` | `strategy` não consta no registry — `message` inclui o nome rejeitado |
| 504 | `CHAT_TIMEOUT` | Run excede 180s — run abortado via `AbortSignal`, sem novas chamadas ao modelo |
| 500 | `INTERNAL_ERROR` | Inesperado — sanitizado, sem stack/payload |

## 2. Semântica

- `reflect: true` ≡ variante `reflect:<strategy>` da arena (mesma execução, mesmos `critique` e métricas somadas).
- Ordem de avaliação do handler: parse do body → resolução do nome no registry → run com timeout. 400 e 422 nunca instanciam estratégia nem tocam o store.
- O timeout é do **servidor**: independente de quantas chamadas o modelo já fez, ultrapassar 180s aborta o run e responde 504 (o resultado parcial não é devolvido).
- Store: um `MemoryStore` semeado por processo — mutações persistem entre requests (comportamento de serviço real); tools já serializam chamadas concorrentes.
- Concorrência: requests simultâneos compartilham o store e o serviço; cada request tem orçamento e sinal próprios.

## 3. Superfície de teste

`createChatServer({store?, registry?, env?, now?})`: todas as dependências injetáveis. Registry fake: `{fake: (deps) => ReasoningStrategy}` — o handler resolve o nome normalmente, exercendo validação, 422 e timeout sem rede. O teste sobe em `listen(0)` e chama via fetch nativo.

## 4. Fora de escopo

Sem autenticação, rate-limit, CORS configurado, HTTPS, persistência real (sequelize/postgres) ou endpoints além de `/chat` (+ `GET /health` trivial opcional para probes).
