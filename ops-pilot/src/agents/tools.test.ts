import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DynamicStructuredTool } from "@langchain/core/tools";

import { IncidentNotFoundError, ServiceNotFoundError } from "../domain/errors.js";
import { freshFixtures } from "../seed/fixtures.js";
import { OperationalService } from "../services/operational-service.js";
import { SqliteOpsStore } from "../store/sqlite-ops-store.js";
import { fixedClock, sequentialUuids } from "../testing/fake-model.js";
import {
  consultarRunbookInputSchema,
  createOpsTools,
  listAlertsInputSchema,
  listIncidentsInputSchema,
  openIncidentToolInputSchema,
  OPS_TOOL_SCHEMAS,
  resolveIncidentInputSchema,
  type AlertDTO,
  type IncidentDTO,
  type RunbookDTO,
} from "./tools.js";

// Suites de tools rodam sobre SqliteOpsStore(":memory:") — o mesmo
// comportamento do store real de produção (spec FR-012).

async function makeTools() {
  const store = new SqliteOpsStore(":memory:");
  await store.applyFixtures(freshFixtures());
  const service = new OperationalService(store, {
    createId: sequentialUuids(),
    now: fixedClock(),
  });
  return { tools: createOpsTools(service), store };
}

const toolByName = (tools: DynamicStructuredTool[], name: string) =>
  tools.find((t) => t.name === name)!;

describe("schemas strict das tools (contratos §3)", () => {
  it("rejeita chaves extras e valores fora dos enums", () => {
    assert.throws(() =>
      listAlertsInputSchema.parse({ status: "firing", extra: 1 }),
    );
    assert.throws(() => listAlertsInputSchema.parse({ status: "all" }));
    assert.throws(() => listIncidentsInputSchema.parse({ status: "firing" }));
    assert.throws(() =>
      openIncidentToolInputSchema.parse({
        title: "x",
        service: "auth",
        severity: "urgent",
      }),
    );
    assert.throws(() =>
      resolveIncidentInputSchema.parse({ id: "123", foo: true }),
    );
    assert.throws(() => consultarRunbookInputSchema.parse({ service: "AUTH_" }));
  });

  it("list_incidents usa 'open' como default e resolve_incident exige summary", () => {
    assert.equal(listIncidentsInputSchema.parse({}).status, "open");
    assert.equal(
      resolveIncidentInputSchema.safeParse({
        id: "550e8400-e29b-41d4-a716-446655440000",
      }).success,
      false,
    );
  });

  it("OPS_TOOL_SCHEMAS expõe os cinco nomes de ferramenta", () => {
    assert.deepEqual(Object.keys(OPS_TOOL_SCHEMAS).sort(), [
      "consultar_runbook",
      "list_alerts",
      "list_incidents",
      "open_incident",
      "resolve_incident",
    ]);
  });
});

describe("tools sobre OperationalService (US1)", () => {
  it("list_alerts devolve DTO com campo service e lista ordenada", async () => {
    const { tools } = await makeTools();
    const out = JSON.parse(
      (await toolByName(tools, "list_alerts").invoke({ status: "firing" })) as string,
    ) as { alerts: AlertDTO[] };
    assert.equal(out.alerts.length, 3);
    assert.equal(out.alerts[0].service, "api-gateway");
    assert.ok(!("serviceId" in out.alerts[0]));
  });

  it("open_incident mapeia service→serviceId e retorna DTO open", async () => {
    const { tools } = await makeTools();
    const out = JSON.parse(
      (await toolByName(tools, "open_incident").invoke({
        title: "Falha no auth",
        service: "auth",
        severity: "medium",
      })) as string,
    ) as { incident: IncidentDTO };
    assert.equal(out.incident.status, "open");
    assert.equal(out.incident.service, "auth");
    assert.equal(out.incident.resolvedAt, null);
    assert.equal(out.incident.summary, null);
  });

  it("list_incidents filtra open/resolved/all com default open", async () => {
    const { tools } = await makeTools();
    const open = JSON.parse(
      (await toolByName(tools, "open_incident").invoke({
        title: "fila travada",
        service: "orders",
        severity: "high",
      })) as string,
    ) as { incident: IncidentDTO };
    const second = JSON.parse(
      (await toolByName(tools, "open_incident").invoke({
        title: "latência gateway",
        service: "api-gateway",
        severity: "medium",
      })) as string,
    ) as { incident: IncidentDTO };
    await toolByName(tools, "resolve_incident").invoke({
      id: second.incident.id,
      summary: "gateway reiniciado",
    });

    const def = JSON.parse(
      (await toolByName(tools, "list_incidents").invoke({})) as string,
    ) as { incidents: IncidentDTO[] };
    assert.equal(def.incidents.length, 1);
    assert.equal(def.incidents[0].id, open.incident.id);

    const resolved = JSON.parse(
      (await toolByName(tools, "list_incidents").invoke({ status: "resolved" })) as string,
    ) as { incidents: IncidentDTO[] };
    assert.equal(resolved.incidents.length, 1);
    assert.equal(resolved.incidents[0].summary, "gateway reiniciado");

    const all = JSON.parse(
      (await toolByName(tools, "list_incidents").invoke({ status: "all" })) as string,
    ) as { incidents: IncidentDTO[] };
    assert.equal(all.incidents.length, 2);
  });

  it("resolve_incident exige summary, resolve e falha traduzida para ID ausente", async () => {
    const { tools } = await makeTools();
    const open = JSON.parse(
      (await toolByName(tools, "open_incident").invoke({
        title: "fila travada",
        service: "orders",
        severity: "high",
      })) as string,
    ) as { incident: IncidentDTO };

    await assert.rejects(() =>
      toolByName(tools, "resolve_incident").invoke({ id: open.incident.id }),
    );

    const resolved = JSON.parse(
      (await toolByName(tools, "resolve_incident").invoke({
        id: open.incident.id,
        summary: "consumer reiniciado",
      })) as string,
    ) as { incident: IncidentDTO };
    assert.equal(resolved.incident.status, "resolved");
    assert.equal(resolved.incident.summary, "consumer reiniciado");
    assert.notEqual(resolved.incident.resolvedAt, null);

    await assert.rejects(
      () =>
        toolByName(tools, "resolve_incident").invoke({
          id: "550e8400-e29b-41d4-a716-446655440000",
          summary: "x",
        }),
      IncidentNotFoundError,
    );
    await assert.rejects(
      () =>
        toolByName(tools, "open_incident").invoke({
          title: "svc fantasma",
          service: "nao-existe",
          severity: "low",
        }),
      ServiceNotFoundError,
    );
  });

  it("consultar_runbook retorna passos ordenados ou mensagem de ausência", async () => {
    const { tools } = await makeTools();
    const payments = JSON.parse(
      (await toolByName(tools, "consultar_runbook").invoke({ service: "payments" })) as string,
    ) as { runbooks: RunbookDTO[] };
    assert.equal(payments.runbooks.length, 2);
    assert.ok(payments.runbooks[0].steps.length > 1);
    assert.equal(payments.runbooks[0].service, "payments");

    const empty = JSON.parse(
      (await toolByName(tools, "consultar_runbook").invoke({ service: "orders" })) as string,
    ) as { runbooks: RunbookDTO[]; message: string };
    assert.equal(empty.runbooks.length, 0);
    assert.match(empty.message, /nenhum runbook/);

    await assert.rejects(
      () => toolByName(tools, "consultar_runbook").invoke({ service: "fantasma" }),
      ServiceNotFoundError,
    );
  });

  it("erro de schema não produz mutação no store", async () => {
    const { tools, store } = await makeTools();
    await assert.rejects(() =>
      toolByName(tools, "open_incident").invoke({
        title: "x",
        service: "auth",
        severity: "urgent",
        extra: true,
      }),
    );
    assert.equal((await store.listIncidents("all")).length, 0);
    store.close();
  });
});
