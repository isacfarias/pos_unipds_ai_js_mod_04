import { randomUUID } from "node:crypto";
import { parseArgs } from "node:util";

import { createPlanAndExecuteStrategy } from "./agents/plan-and-execute.js";
import { createReactStrategy } from "./agents/react.js";
import { createModel } from "./agents/model.js";
import { createOpsTools } from "./agents/tools.js";
import type {
  ReasoningResult,
  ReasoningStrategy,
} from "./agents/contracts.js";
import { readModelEnv } from "./config/env.js";
import { sanitizeError, ValidationError } from "./domain/errors.js";
import type { Service } from "./models/entities.js";
import { MemoryStore } from "./models/memory-store.js";
import type { StorePort } from "./models/store.js";
import { freshFixtures } from "./seed/fixtures.js";
import { OperationalService } from "./services/operational-service.js";

// Bench comparativo (prompt-comparativo): 3 cenários × react/plan-and-execute.
// O "acerto" é verificado no ESTADO do store após o run — não no texto da
// resposta — exceto quando o cenário é puramente informativo (C1/C3 pedem
// uma contagem na resposta, verificada como complemento ao estado).

const USAGE = `uso: npm run bench -- [--scenario C1|C2|C3|all] [--no-replanner] [--max-iterations N]
  --scenario         executa apenas um cenário (padrão: all)
  --no-replanner     plan-and-execute sem o replanner (executor até esgotar o plano)
  --max-iterations   orçamento de chamadas por run (padrão: 16)
  --help             esta mensagem`;

interface BenchArgs {
  scenario: string; // "all" | "C1" | "C2" | "C3"
  noReplanner: boolean;
  maxIterations: number;
}

function parseBenchArgs(argv: readonly string[]): BenchArgs {
  const parsed = parseArgs({
    args: argv as string[],
    options: {
      scenario: { type: "string" },
      "no-replanner": { type: "boolean" },
      "max-iterations": { type: "string" },
      help: { type: "boolean" },
    },
    strict: true,
  });
  if (parsed.values.help) {
    console.log(USAGE);
    process.exit(0);
  }
  if ((parsed.positionals ?? []).length > 0) {
    throw new ValidationError("unexpected positional arguments");
  }
  const scenario = String(parsed.values.scenario ?? "all");
  if (!["all", "c1", "c2", "c3"].includes(scenario.toLowerCase())) {
    throw new ValidationError(`unknown scenario: ${scenario}`);
  }
  let maxIterations = 16;
  if (parsed.values["max-iterations"] !== undefined) {
    const raw = String(parsed.values["max-iterations"]);
    if (!/^[0-9]+$/.test(raw) || Number(raw) < 1) {
      throw new ValidationError("--max-iterations must be a positive integer");
    }
    maxIterations = Number(raw);
  }
  return {
    scenario: scenario.toLowerCase() === "all" ? "all" : scenario.toUpperCase(),
    noReplanner: parsed.values["no-replanner"] === true,
    maxIterations,
  };
}

interface Check {
  pass: boolean;
  detail: string;
}

interface ScenarioDef {
  id: string;
  input: string;
  // Serviços adicionais semeados só neste cenário (aditivo ao seed canônico).
  extraServices?: Service[];
  check(store: StorePort, result: ReasoningResult): Promise<Check>;
}

// C2 usa serviços fora das fixtures — semeados aditivamente por cenário.
const C2_SERVICES: Service[] = (
  [
    ["checkout", "high"],
    ["payment", "critical"],
    ["catalog", "medium"],
  ] as const
).map(([id, tier]) => ({ id, name: id, tier }));

const SCENARIOS: ScenarioDef[] = [
  {
    id: "C1",
    // Direto: pergunta informativa. Estado não deve mudar; a resposta precisa
    // identificar o alerta crítico firing (alert-002 / payments) ou a contagem.
    input: "Quando alertas críticos estão disparados?",
    async check(store, result) {
      const incidents = await store.listIncidents();
      const firing = await store.listAlerts("firing");
      const critical = firing.filter((a) => a.severity === "critical");
      const mentions =
        critical.some(
          (a) =>
            result.answer.toLowerCase().includes(a.serviceId) ||
            result.answer.toLowerCase().includes(a.id.toLowerCase()),
        ) || new RegExp(`\\b${critical.length}\\b`).test(result.answer);
      const pass =
        result.status === "completed" && incidents.length === 0 && mentions;
      return {
        pass,
        detail: pass
          ? ""
          : `esperado: 0 incidentes (há ${incidents.length}) e resposta citando ${critical
              .map((a) => `${a.id}/${a.serviceId}`)
              .join(", ") || "nenhum crítico"}`,
      };
    },
  },
  {
    id: "C2",
    // Estruturado: 3 incidentes sev2 (convenção SRE → severity "high") para
    // checkout, payment e catalog NESSA ORDEM; o primeiro resolvido.
    input:
      "Abra três incidentes sev2 para os serviços checkout, payment e catalog, nessa mesma ordem, e resolva o primeiro.",
    extraServices: C2_SERVICES,
    async check(store, result) {
      const incidents = await store.listIncidents();
      const expected = ["checkout", "payment", "catalog"];
      const services = incidents.map((i) => i.serviceId);
      const ordered = expected.every(
        (serviceId, index) => services[index] === serviceId,
      );
      const allSev2 = incidents.every((i) => i.severity === "high");
      const firstResolved = incidents[0]?.status === "resolved";
      const restOpen = incidents.slice(1).every((i) => i.status === "open");
      const pass =
        result.status === "completed" &&
        incidents.length === 3 &&
        ordered &&
        allSev2 &&
        firstResolved &&
        restOpen;
      return {
        pass,
        detail: pass
          ? ""
          : `esperado: [checkout,payment,catalog] sev2/high, 1º resolvido — ` +
            `obtido: [${services.join(",")}] ` +
            `status=[${incidents.map((i) => i.status).join(",")}] ` +
            `severity=[${incidents.map((i) => i.severity).join(",")}]`,
      };
    },
  },
  {
    id: "C3",
    // Dinâmico: incidente para o alerta firing MAIS ANTIGO. Os createdAt das
    // fixtures empatam — o mais antigo é o primeiro na ordem de listagem
    // (alert-001 → api-gateway). "Quantos sobraram" = firing restantes = 2.
    input:
      "Dos alertas que estão disparando, abra um incidente para o mais antigo e diga quantos sobraram.",
    async check(store, result) {
      const incidents = await store.listIncidents();
      const firing = await store.listAlerts("firing");
      const remaining = firing.length - 1; // o mais antigo foi endereçado
      const saysRemaining = new RegExp(`\\b${remaining}\\b|dois`).test(
        result.answer,
      );
      const pass =
        result.status === "completed" &&
        incidents.length === 1 &&
        incidents[0]?.serviceId === "api-gateway" &&
        saysRemaining;
      return {
        pass,
        detail: pass
          ? ""
          : `esperado: 1 incidente para api-gateway e resposta dizendo "${remaining}" restantes — ` +
            `obtido: [${incidents.map((i) => i.serviceId).join(",")}]`,
      };
    },
  },
];

interface Row {
  scenario: string;
  strategy: string;
  hit: string;
  llmCalls: string;
  latencyMs: string;
  detail: string;
}

function formatTable(rows: Row[]): string {
  const header: Row = {
    scenario: "cenário",
    strategy: "estratégia",
    hit: "acerto",
    llmCalls: "llmCalls",
    latencyMs: "latencyMs",
    detail: "",
  };
  const all = [header, ...rows];
  const width = (key: keyof Omit<Row, "detail">) =>
    Math.max(...all.map((row) => row[key].length));
  const pad = (value: string, size: number) => value.padEnd(size);
  const ws = {
    scenario: width("scenario"),
    strategy: width("strategy"),
    hit: width("hit"),
    llmCalls: width("llmCalls"),
    latencyMs: width("latencyMs"),
  };
  const line = (row: Row) =>
    `${pad(row.scenario, ws.scenario)} | ${pad(row.strategy, ws.strategy)} | ` +
    `${pad(row.hit, ws.hit)} | ${pad(row.llmCalls, ws.llmCalls)} | ${pad(row.latencyMs, ws.latencyMs)}`;
  const separator = `${"-".repeat(ws.scenario)}-+-${"-".repeat(ws.strategy)}-+-` +
    `${"-".repeat(ws.hit)}-+-${"-".repeat(ws.llmCalls)}-+-${"-".repeat(ws.latencyMs)}`;
  return [line(header), separator, ...rows.map(line)].join("\n");
}

async function main(): Promise<number> {
  let args: BenchArgs;
  try {
    args = parseBenchArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`error: ${sanitizeError(error).message}`);
    console.error(USAGE);
    return 2;
  }

  let config;
  try {
    config = readModelEnv();
  } catch (error) {
    console.error(`error: ${sanitizeError(error).message}`);
    return 2;
  }
  const env: NodeJS.ProcessEnv = {
    OPENROUTER_API_KEY: config.apiKey,
    OPENROUTER_MODEL: config.model,
  };

  const scenarios = SCENARIOS.filter(
    (scenario) => args.scenario === "all" || scenario.id === args.scenario,
  );
  const strategyNames = ["react", "plan-and-execute"];

  console.log(
    `bench scenarios=${scenarios.map((s) => s.id).join(",")} ` +
      `strategies=${strategyNames.join(",")} ` +
      `noReplanner=${args.noReplanner} maxIterations=${args.maxIterations}`,
  );

  const rows: Row[] = [];
  const failures: string[] = [];
  for (const scenario of scenarios) {
    for (const name of strategyNames) {
      const store = new MemoryStore();
      await store.applyFixtures({
        ...freshFixtures(),
        services: [
          ...freshFixtures().services,
          ...(scenario.extraServices ?? []),
        ],
      });
      const service = new OperationalService(store, {
        createId: () => randomUUID(),
        now: () => new Date(),
      });
      const strategyDeps = {
        makeModel: (budget: import("./agents/budget.js").BudgetController, signal?: AbortSignal) =>
          createModel({ budget, signal, env }),
        tools: createOpsTools(service),
        maxIterations: args.maxIterations,
      };
      const strategy: ReasoningStrategy =
        name === "react"
          ? createReactStrategy(strategyDeps)
          : createPlanAndExecuteStrategy({
              ...strategyDeps,
              replanner: !args.noReplanner,
            });

      let row: Row;
      try {
        const result = await strategy.run(scenario.input);
        const check = await scenario.check(store, result);
        row = {
          scenario: scenario.id,
          strategy: name + (name === "plan-and-execute" && args.noReplanner ? "*" : ""),
          hit: check.pass ? "sim" : "não",
          llmCalls: String(result.metrics.llmCalls),
          latencyMs: String(Math.round(result.metrics.latencyMs)),
          detail: check.pass ? "" : `${check.detail} [status=${result.status}]`,
        };
      } catch (error) {
        const safe = sanitizeError(error);
        row = {
          scenario: scenario.id,
          strategy: name,
          hit: "não",
          llmCalls: "-",
          latencyMs: "-",
          detail: `${safe.code} ${safe.message}`,
        };
      }
      rows.push(row);
      if (row.detail) failures.push(`${row.scenario}/${row.strategy}: ${row.detail}`);
    }
  }

  console.log(formatTable(rows));
  for (const failure of failures) {
    console.log(`  ✗ ${failure}`);
  }
  return failures.length === 0 ? 0 : 1;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    console.error(`error: ${sanitizeError(error).message}`);
    process.exitCode = 1;
  });
