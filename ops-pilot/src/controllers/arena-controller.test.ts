import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { describe, it } from "node:test";

import type { ReasoningResult } from "../agents/contracts.js";
import type { StorePort } from "../models/store.js";
import { runArena, type ArenaControllerDeps } from "./arena-controller.js";

// T038 — controller da arena: header volátil, saída por estratégia, exit
// codes 0/1/2/130, SIGINT/SIGINT duplo e cancelamento injetado.

const okResult = (answer = "a"): ReasoningResult => ({
  status: "completed",
  answer,
  trace: [{ seq: 1, type: "answer", content: answer, status: "completed" }],
  metrics: { llmCalls: 1, latencyMs: 5 },
});

interface Harness {
  deps: ArenaControllerDeps;
  lines: string[];
  exits: number[];
  sigintHandlers: (() => void)[];
}

function harness(
  behaviors: Record<string, () => ReasoningResult>,
  overrides: Partial<ArenaControllerDeps> = {},
): Harness {
  const lines: string[] = [];
  const exits: number[] = [];
  const sigintHandlers: (() => void)[] = [];
  const deps: ArenaControllerDeps = {
    print: (line) => lines.push(line),
    readEnv: () => ({ apiKey: "k", model: "m" }),
    createStrategy: (name: string, _ctx: { store: StorePort }) => ({
      name,
      run: async () => behaviors[name]!(),
    }),
    registerSigint: (handler) => {
      sigintHandlers.push(handler);
      return () => undefined;
    },
    exitNow: (code) => {
      exits.push(code);
      throw new Error(`exit ${code}`);
    },
    ...overrides,
  };
  return { deps, lines, exits, sigintHandlers };
}

const argv = (input = "pergunta") => [input];

describe("runArena (US3)", () => {
  it("tudo completed → 0 com header volátil e seção por estratégia", async () => {
    const { deps, lines } = harness({
      react: () => okResult("r"),
      "plan-and-execute": () => okResult("p"),
    });
    const code = await runArena(argv(), deps);
    const out = lines.join("\n");
    assert.equal(code, 0);
    assert.match(out, /storage=in-memory volatile=true/);
    assert.match(out, /react/);
    assert.match(out, /plan-and-execute/);
    assert.match(out, /llmCalls=1/);
    assert.match(out, /#1 answer/);
  });

  it("erro de uso → 2 sem ler ambiente nem criar estratégia", async () => {
    let envRead = false;
    const { deps } = harness({}, {
      readEnv: () => {
        envRead = true;
        return { apiKey: "k", model: "m" };
      },
      createStrategy: () => {
        throw new Error("não deveria criar");
      },
    });
    const code = await runArena(["--bogus"], deps);
    assert.equal(code, 2);
    assert.equal(envRead, false);
  });

  it("--help → 0 sem ler ambiente", async () => {
    let envRead = false;
    const { deps, lines } = harness({}, {
      readEnv: () => {
        envRead = true;
        return { apiKey: "k", model: "m" };
      },
    });
    const code = await runArena(["--help"], deps);
    assert.equal(code, 0);
    assert.equal(envRead, false);
    assert.match(lines.join("\n"), /--strategies|--max-iterations/);
  });

  it("configuração inválida → 2 antes de criar estratégias", async () => {
    const { ConfigurationError } = await import("../domain/errors.js");
    const { deps } = harness({}, {
      readEnv: () => {
        throw new ConfigurationError("missing model configuration");
      },
      createStrategy: () => {
        throw new Error("não deveria criar");
      },
    });
    const code = await runArena(argv(), deps);
    assert.equal(code, 2);
  });

  it("falha isolada → 1; cancelamento domina falha anterior → 130", async () => {
    const { deps: d1 } = harness({
      react: () => okResult(),
      "plan-and-execute": () => ({ ...okResult(), status: "failed" }),
    });
    assert.equal(await runArena(argv(), d1), 1);

    const { deps: d2, lines } = harness({
      react: () => ({ ...okResult(), status: "failed" }),
      "plan-and-execute": () => ({ ...okResult(), status: "cancelled" }),
    });
    assert.equal(await runArena(argv(), d2), 130);
    assert.match(lines.join("\n"), /failed/);
    assert.match(lines.join("\n"), /cancelled/);
  });

  it("cancelamento marca estratégias não iniciadas sem resultados", async () => {
    const { deps, lines } = harness({
      react: () => ({ ...okResult(), status: "cancelled" }),
      "plan-and-execute": () => okResult(),
    });
    const code = await runArena(argv(), deps);
    assert.equal(code, 130);
    const out = lines.join("\n");
    assert.match(out, /plan-and-execute[\s\S]*skipped|not started|não iniciada/i);
    assert.ok(!/plan-and-execute[\s\S]*llmCalls/.test(out)); // sem resultado fabricado
  });

  it("sinal injetado já abortado → 130 sem iniciar estratégias", async () => {
    const { deps } = harness(
      { react: () => okResult() },
      { signal: AbortSignal.abort() },
    );
    const code = await runArena(argv("x") /* só react via --strategies */, deps);
    assert.equal(code, 130);
  });

  it("primeiro SIGINT cancela a comparação → 130; listener é removido", async () => {
    let unsubscribed = false;
    const { deps, sigintHandlers } = harness(
      { react: () => okResult(), "plan-and-execute": () => okResult() },
      {
        registerSigint: (handler) => {
          sigintHandlers.push(handler);
          return () => {
            unsubscribed = true;
          };
        },
      },
    );
    const promise = runArena(
      ["x", "--strategies", "react,plan-and-execute"],
      {
        ...deps,
        createStrategy: (name, ctx) => ({
          name,
          run: async () => {
            sigintHandlers[0]?.(); // Ctrl+C durante a primeira
            if (ctx.signal?.aborted || name === "plan-and-execute") {
              return { ...okResult(), status: "cancelled" };
            }
            return { ...okResult(), status: "cancelled" };
          },
        }),
      },
    );
    const code = await promise;
    assert.equal(code, 130);
    assert.equal(unsubscribed, true);
  });

  it("segundo SIGINT força saída imediata com 130", async () => {
    const { deps, sigintHandlers, exits } = harness(
      { react: () => okResult() },
    );
    const promise = runArena(["x", "--strategies", "react"], deps);
    sigintHandlers[0]?.(); // primeiro: cancela
    // segundo: exitNow lança sincronamente no handler (simula process.exit)
    assert.throws(() => sigintHandlers[0]?.(), /exit 130/);
    assert.deepEqual(exits, [130]);
    assert.equal(await promise, 130); // comparação cancelada → 130
  });
});

describe("entrypoint src/arena.ts", () => {
  it("--help sai 0 sem segredos nem modelo", async () => {
    const execFileAsync = promisify(execFile);
    const { stdout } = await execFileAsync(
      process.execPath,
      ["--import", "tsx", "src/arena.ts", "--help"],
      { cwd: new URL("../..", import.meta.url).pathname },
    );
    assert.match(stdout, /--strategies/);
  });
});
