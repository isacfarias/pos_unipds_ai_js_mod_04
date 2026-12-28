import type { SeedFixtures } from "../models/store.js";
import type { Alert, Runbook, Service } from "../models/entities.js";

// Fixtures canônicas (data-model.md: Fixtures e seed) — imutáveis na definição;
// cada store recebe cópia profunda via freshFixtures().

const ALERT_CREATED_AT = "2026-01-01T00:00:00.000Z";

const seedServiceRows: Service[] = [
  { id: "api-gateway", name: "API Gateway", tier: "high" },
  { id: "auth", name: "Authentication", tier: "high" },
  { id: "payments", name: "Payments", tier: "critical" },
  { id: "orders", name: "Orders", tier: "medium" },
  { id: "notifications", name: "Notifications", tier: "low" },
];

const SEED_SERVICES: readonly Service[] = Object.freeze(
  seedServiceRows.map((service) => Object.freeze({ ...service })),
);

const seedAlertRows: Omit<Alert, "createdAt">[] = [
  { id: "alert-001", serviceId: "api-gateway", description: "Latência elevada no gateway", severity: "high", status: "firing" },
  { id: "alert-002", serviceId: "payments", description: "Falhas no processamento de pagamentos", severity: "critical", status: "firing" },
  { id: "alert-003", serviceId: "auth", description: "Taxa elevada de falhas de autenticação", severity: "medium", status: "firing" },
  { id: "alert-004", serviceId: "orders", description: "Fila de pedidos normalizada", severity: "high", status: "resolved" },
  { id: "alert-005", serviceId: "notifications", description: "Entrega de notificações recuperada", severity: "low", status: "resolved" },
  { id: "alert-006", serviceId: "payments", description: "Conectividade de pagamentos recuperada", severity: "medium", status: "resolved" },
];

const SEED_ALERTS: readonly Alert[] = Object.freeze(
  seedAlertRows.map((alert) =>
    Object.freeze({ ...alert, createdAt: ALERT_CREATED_AT }),
  ),
);

const seedRunbookRows: Runbook[] = [
  {
      id: "runbook-checkout",
      serviceId: "payments",
      title: "Fluxo de checkout indisponível",
      steps: [
        "Verificar alertas firing em payments e api-gateway",
        "Checar taxa de erro do endpoint de checkout nos últimos 15 minutos",
        "Validar conectividade com o provedor de pagamento",
        "Se falha persistir, abrir incidente critical em payments e acionar o time de checkout",
      ],
    },
    {
      id: "runbook-payments",
      serviceId: "payments",
      title: "Falhas no processamento de pagamentos",
      steps: [
        "Confirmar se alert-002 está firing",
        "Inspecionar logs do worker de pagamentos em busca de timeouts",
        "Reiniciar o pool de conexões com o gateway do provedor",
        "Reprocessar transações pendentes e monitorar a taxa de sucesso",
      ],
    },
    {
      id: "runbook-auth",
      serviceId: "auth",
      title: "Taxa elevada de falhas de autenticação",
      steps: [
        "Verificar se o aumento é de tentativas inválidas (brute force) ou erros internos",
        "Checar disponibilidade do provedor de identidade",
        "Se ataque: ativar rate limiting reforçado no api-gateway",
        "Se indisponibilidade do provedor: abrir incidente high em auth",
      ],
    },
];

const SEED_RUNBOOKS: readonly Runbook[] = Object.freeze(
  seedRunbookRows.map((runbook) => Object.freeze({ ...runbook })),
);

export const SEED_FIXTURES: SeedFixtures = Object.freeze({
  services: SEED_SERVICES,
  alerts: SEED_ALERTS,
  runbooks: SEED_RUNBOOKS,
});

// Cópia profunda e mutável: mutar o resultado nunca altera as fixtures.
export function freshFixtures(): SeedFixtures {
  return {
    services: SEED_SERVICES.map((service) => ({ ...service })),
    alerts: SEED_ALERTS.map((alert) => ({ ...alert })),
    runbooks: SEED_RUNBOOKS.map((runbook) => ({ ...runbook, steps: [...runbook.steps] })),
  };
}
