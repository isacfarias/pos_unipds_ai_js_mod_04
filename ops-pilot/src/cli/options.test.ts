import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseArenaArgs } from "./options.js";
import { ValidationError } from "../domain/errors.js";

// T036 — parsing da CLI (contratos §5): posicional, defaults, alias,
// duplicatas e help sem configurar modelo.

const parse = (argv: string[]) => {
  const result = parseArenaArgs(argv);
  if (result.help) throw new Error("expected non-help args");
  return result;
};

describe("parseArenaArgs", () => {
  it("input posicional com defaults: ambas as estratégias e limite 16", () => {
    assert.deepEqual(parse(["como está o plantão?"]), {
      help: false,
      input: "como está o plantão?",
      strategies: ["react", "plan-and-execute"],
      maxIterations: 16,
    });
  });

  it("--strategies seleciona um ou ambos os nomes", () => {
    assert.deepEqual(parse(["x", "--strategies", "react"]).strategies, ["react"]);
    assert.deepEqual(
      parse(["x", "--strategies", "plan-and-execute"]).strategies,
      ["plan-and-execute"],
    );
    assert.deepEqual(
      parse(["x", "--strategies", "react,plan-and-execute"]).strategies,
      ["react", "plan-and-execute"],
    );
  });

  it("--strategies aceita variantes reflect:*; default segue nas bases", () => {
    assert.deepEqual(
      parse(["x", "--strategies", "reflect:react"]).strategies,
      ["reflect:react"],
    );
    assert.deepEqual(
      parse(["x", "--strategies", "reflect:plan-and-execute"]).strategies,
      ["reflect:plan-and-execute"],
    );
    assert.deepEqual(
      parse(["x", "--strategies", "react,reflect:react"]).strategies,
      ["react", "reflect:react"],
    );
    assert.deepEqual(parse(["x"]).strategies, ["react", "plan-and-execute"]);
  });

  it("--strategies rejeita prefixo reflect: com base desconhecida", () => {
    for (const bad of ["reflect:bogus", "reflect:", "reflect", "reflect:react:react"]) {
      assert.throws(() => parse(["x", "--strategies", bad]), ValidationError, bad);
    }
  });

  it("--strategies remove espaços e rejeita vazios/desconhecidos/duplicados", () => {
    assert.deepEqual(
      parse(["x", "--strategies", " react , plan-and-execute "]).strategies,
      ["react", "plan-and-execute"],
    );
    for (const bad of ["", "react,", ",react", "react,,plan-and-execute", "bogus", "react,react"]) {
      assert.throws(() => parse(["x", "--strategies", bad]), ValidationError, bad);
    }
  });

  it("--max-iterations e o alias literal --max-interations são equivalentes", () => {
    assert.equal(parse(["x", "--max-iterations", "32"]).maxIterations, 32);
    assert.equal(parse(["x", "--max-interations", "32"]).maxIterations, 32);
  });

  it("as duas flags de limite com valor igual são aceitas; divergentes erro", () => {
    const ok = parse(["x", "--max-iterations", "20", "--max-interations", "20"]);
    assert.equal(ok.maxIterations, 20);
    assert.throws(
      () => parse(["x", "--max-iterations", "20", "--max-interations", "21"]),
      ValidationError,
    );
  });

  it("rejeita limite inválido e repetição da mesma opção", () => {
    for (const bad of ["abc", "0", "-1", "1.5", "16x", ""]) {
      assert.throws(() => parse(["x", "--max-iterations", bad]), ValidationError, bad);
    }
    assert.throws(
      () => parse(["x", "--max-iterations", "8", "--max-iterations", "8"]),
      ValidationError,
    );
    assert.throws(
      () => parse(["x", "--strategies", "react", "--strategies", "react"]),
      ValidationError,
    );
  });

  it("rejeita flag desconhecida, posicional ausente/vazio e posicional extra", () => {
    assert.throws(() => parse(["x", "--bogus"]), ValidationError);
    assert.throws(() => parse([]), ValidationError);
    assert.throws(() => parse(["   "]), ValidationError);
    assert.throws(() => parse(["a", "b"]), ValidationError);
  });

  it("--help não exige input nem configuração", () => {
    assert.deepEqual(parseArenaArgs(["--help"]), { help: true });
    assert.deepEqual(parseArenaArgs(["x", "--help"]), { help: true });
  });
});
