import { parseArgs } from "node:util";

import { ValidationError } from "../domain/errors.js";
import { DEFAULT_MAX_ITERATIONS } from "../agents/contracts.js";

// Parsing nativo da CLI (contratos §5): um posicional, --strategies,
// --max-iterations com alias literal --max-interations e --help.
// Nenhuma configuração de modelo é lida aqui — uso inválido falha cedo.

// Bases executam por padrão; variantes reflect:* só quando solicitadas
// (contracts/reflection.md §8).
const BASE_STRATEGY_NAMES = ["react", "plan-and-execute"] as const;
const STRATEGY_NAMES = [
  ...BASE_STRATEGY_NAMES,
  "reflect:react",
  "reflect:plan-and-execute",
] as const;
export type StrategyName = (typeof STRATEGY_NAMES)[number];

export type ArenaArgs =
  | { help: true }
  | {
      help: false;
      input: string;
      strategies: StrategyName[];
      maxIterations: number;
    };

const OPTION_SPEC = {
  strategies: { type: "string" },
  "max-iterations": { type: "string" },
  "max-interations": { type: "string" },
  help: { type: "boolean" },
} as const;

export function parseArenaArgs(argv: readonly string[]): ArenaArgs {
  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: argv as string[],
      options: OPTION_SPEC,
      allowPositionals: true,
      strict: true,
      tokens: true,
    });
  } catch (error) {
    throw new ValidationError(
      `invalid usage: ${(error as Error).message}`,
      { cause: error },
    );
  }

  // Repetição da mesma opção é inválida (contratos §5).
  const seenOptions = new Map<string, number>();
  for (const token of parsed.tokens ?? []) {
    if (token.kind === "option") {
      const count = (seenOptions.get(token.name) ?? 0) + 1;
      seenOptions.set(token.name, count);
      if (count > 1) {
        throw new ValidationError(`option used more than once: --${token.name}`);
      }
    }
  }

  const values = parsed.values as Record<string, string | boolean | undefined>;
  if (values.help === true) {
    return { help: true };
  }

  const positionals = parsed.positionals;
  if (positionals.length !== 1 || positionals[0].trim().length === 0) {
    throw new ValidationError(
      "expected exactly one non-empty positional input",
    );
  }

  const strategies = parseStrategies(values.strategies);
  const maxIterations = parseLimit(
    values["max-iterations"],
    values["max-interations"],
  );

  return {
    help: false,
    input: positionals[0].trim(),
    strategies,
    maxIterations,
  };
}

function parseStrategies(value: string | boolean | undefined): StrategyName[] {
  if (value === undefined) {
    return [...BASE_STRATEGY_NAMES];
  }
  const names = String(value).split(",").map((name) => name.trim());
  if (names.some((name) => name.length === 0)) {
    throw new ValidationError("--strategies contains an empty name");
  }
  const unique = new Set(names);
  if (unique.size !== names.length) {
    throw new ValidationError("--strategies contains duplicates");
  }
  for (const name of names) {
    if (!(STRATEGY_NAMES as readonly string[]).includes(name)) {
      throw new ValidationError(`unknown strategy: ${name}`);
    }
  }
  return names as StrategyName[];
}

function parseLimit(
  canonical: string | boolean | undefined,
  alias: string | boolean | undefined,
): number {
  const parse = (raw: string, flag: string): number => {
    if (!/^[0-9]+$/.test(raw)) {
      throw new ValidationError(`${flag} must be a positive integer`);
    }
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new ValidationError(`${flag} must be a positive safe integer`);
    }
    return value;
  };
  const a =
    canonical === undefined ? undefined : parse(String(canonical), "--max-iterations");
  const b =
    alias === undefined ? undefined : parse(String(alias), "--max-interations");
  if (a !== undefined && b !== undefined && a !== b) {
    throw new ValidationError(
      "--max-iterations and --max-interations diverge",
    );
  }
  return a ?? b ?? DEFAULT_MAX_ITERATIONS;
}
