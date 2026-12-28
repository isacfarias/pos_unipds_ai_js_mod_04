# Quickstart: Tool de status de provedores externos

## Pré-requisitos

- Node.js >= 22 (fetch/AbortSignal nativos); nenhuma dependência nova.
- Rede só para validação manual real — testes são 100% offline (fake fetch).

## Cenário 1 — Verificação automatizada (sem rede)

```bash
npm run typecheck && npm test
```

Esperado: verde. `provider-status.test.ts` cobre com fake fetch: sucesso github/cloudflare/default, timeout, erro de rede, 5xx com retry único (exatamente 2 chamadas), falha total com string legível, 200 inválido e 4xx sem retry.

## Cenário 2 — Tool isolada com fetch fake

Em `src/agents/tools.test.ts`, `createOpsTools(service, { providerFetch: fake })` retorna 6 tools; `check_provider_status.invoke({})` → linha compacta; fake que rejeita → `github status indisponível: ...` sem exceção.

## Cenário 3 — Consulta real (opcional, requer rede)

```bash
node -e "fetch('https://www.githubstatus.com/api/v2/status.json').then(r=>r.json()).then(j=>console.log(j.status))" 
```

Esperado: `{ indicator: 'none', description: 'All Systems Operational' }` — a tool deve produzir `github: none — All Systems Operational`.

## Cenário 4 — Uso pelo agente

Com `npm run serve` ativo, perguntas como "o GitHub está fora do ar?" ou "é problema nosso ou do provedor?" devem fazer o agente invocar `check_provider_status` e citar a linha retornada.

## Regressão

As 5 tools anteriores permanecem inalteradas — suíte de `tools.test.ts` continua verde sobre `SqliteOpsStore(":memory:")`.
