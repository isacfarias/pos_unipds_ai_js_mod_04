import type { SeedFixtures } from "../models/store.js";
import type { Alert, Service } from "../models/entities.js";

// Fixtures canônicas (data-model.md: Fixtures e seed) — imutáveis na definição;
// cada store recebe cópia profunda via freshFixtures().

const ALERT_CREATED_AT = "2026-01-01T00:00:00.000Z";

const SEED_SERVICES: readonly Service[] = Object.freeze(
  [
    { id: "api-gateway", name: "API Gateway" },
    { id: "auth", name: "Authentication" },
    { id: "payments", name: "Payments" },
    { id: "orders", name: "Orders" },
    { id: "notifications", name: "Notifications" },
  ].map((service) => Object.freeze({ ...service })),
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

export const SEED_FIXTURES: SeedFixtures = Object.freeze({
  services: SEED_SERVICES,
  alerts: SEED_ALERTS,
});

// Cópia profunda e mutável: mutar o resultado nunca altera as fixtures.
export function freshFixtures(): SeedFixtures {
  return {
    services: SEED_SERVICES.map((service) => ({ ...service })),
    alerts: SEED_ALERTS.map((alert) => ({ ...alert })),
  };
}
