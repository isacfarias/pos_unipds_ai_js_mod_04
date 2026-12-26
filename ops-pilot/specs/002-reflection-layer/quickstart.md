# Quickstart: Camada Reflection

## Pré-requisitos

- `npm install` já executado na feature 001.
- `OPENROUTER_API_KEY` e `OPENROUTER_MODEL` em `.env` (necessários somente para chamadas reais; testes e `--help` não precisam).

## Verificações offline (sem rede)

```bash
cd ops-pilot
npm test
```

Esperado: suíte completa verde, incluindo `src/agents/reflection.test.ts` (aprovação imediata, reprovação→regeneração, esgotamento de `maxReflection`, orçamento compartilhado, cancelamento, veredito malformado) e os casos novos em `src/cli/options.test.ts`/`src/controllers/arena-controller.test.ts` para nomes `reflect:*`.

## Seed

```bash
npm run seed
```

Esperado: `services=5 alerts=6 incidents=0`, `firing=3 resolved=3`, aviso de volatilidade, exit 0 (inalterado pela feature).

## Smoke real (consome OpenRouter — modelo free)

```bash
npm run arena -- "Liste os alertas firing" --strategies reflect:react --max-iterations 10
```

Esperado:

- `== reflect:react ==` com `status: completed`.
- Trace com `action`/`observation` da base, um `critique` por avaliação e `answer` final.
- `llmCalls` ≥ chamadas da base + 1 (crítico) — e, se houve regeneração, +1 por rodada.

Comparação lado a lado:

```bash
npm run arena -- "Liste os alertas firing" --strategies react,reflect:react --max-iterations 10
```

Esperado: duas seções independentes; `reflect:react` tem `llmCalls` maior (custo da reflexão) e eventos `critique` ausentes na base.

## Exit codes

- `0` — todas as estratégias completed (aprovadas ou com `maxReflection` esgotado).
- `1` — veredito malformado, timeout ou `iteration_limit` (orçamento inclui chamadas extras).
- `2` — uso/configuração inválidos (ex.: `--strategies reflect:bogus`).
- `130` — Ctrl+C ou cancelamento explícito durante qualquer etapa, inclusive crítico/regeneração.
