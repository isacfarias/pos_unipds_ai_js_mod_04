# Quickstart: Endpoint HTTP /chat

## Pré-requisitos

- `npm install` atualizado (express 5.3.0 já declarado).
- `OPENROUTER_API_KEY`/`OPENROUTER_MODEL` em `.env` — somente para o smoke real; testes não precisam.

## Verificações offline (sem rede)

```bash
cd ops-pilot
npm test
```

Esperado: suíte verde incluindo `src/http/server.test.ts` — integração real sobre `listen(0)` com registry fake: 200 com `{answer, trace, metrics}`, 400 com issues do zod, 422 `STRATEGY_NOT_FOUND`, 504 por timeout, `reflect: true` aplicando `withReflection`.

## Smoke real (consome OpenRouter — modelo free)

```bash
npm run serve &              # sobe em :3000 com MemoryStore semeado
curl -s -X POST localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message": "Liste os alertas firing"}'
```

Esperado: 200 com `status: "completed"`, `answer` listando os alertas, `trace` com `action`/`observation`/`answer`, `metrics.llmCalls ≥ 2`.

Com reflexão:

```bash
curl -s -X POST localhost:3000/chat \
  -H 'Content-Type: application/json' \
  -d '{"message": "Liste os alertas firing", "reflect": true}'
```

Esperado: trace com evento `critique` e `llmCalls` maior que a versão base.

Erros:

```bash
curl -s -X POST localhost:3000/chat -d '{"strategy": "bogus"}'   # 422 STRATEGY_NOT_FOUND
curl -s -X POST localhost:3000/chat -d '{"message": 42}'          # 400 VALIDATION_ERROR + issues
curl -s -X POST localhost:3000/chat -d 'não-json'                 # 400 VALIDATION_ERROR
```

## Notas

- Timeout de 180s é difícil de observar no smoke real — é coberto pelo teste de integração com fake que nunca resolve.
- Estado é volátil por processo: restart do servidor perde incidentes abertos (mesmo aviso do seed/arena, em log de startup).
