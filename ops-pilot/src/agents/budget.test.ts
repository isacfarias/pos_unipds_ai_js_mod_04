import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { IterationLimitError, ValidationError } from "../domain/errors.js";
import { BudgetController } from "./budget.js";

// T017 — orçamento de chamadas ao modelo: reserva síncrona antes do envio,
// tentativa bloqueada não conta.

describe("BudgetController", () => {
  it("reserva até max e bloqueia a chamada seguinte", () => {
    const b = new BudgetController(3);
    b.reserve();
    b.reserve();
    b.reserve();
    assert.equal(b.count, 3);
    assert.equal(b.remaining, 0);
    assert.throws(() => b.reserve(), IterationLimitError);
    assert.equal(b.count, 3); // tentativa bloqueada não conta
  });

  it("funciona com max=1", () => {
    const b = new BudgetController(1);
    b.reserve();
    assert.throws(() => b.reserve(), IterationLimitError);
  });

  it("rejeita limites inválidos", () => {
    for (const max of [0, -1, 1.5, NaN, Infinity]) {
      assert.throws(() => new BudgetController(max), ValidationError);
    }
  });
});
