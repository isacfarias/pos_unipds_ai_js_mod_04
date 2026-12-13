import { IterationLimitError, ValidationError } from "../domain/errors.js";

// Orçamento compartilhado por run: planner, executor, subagentes e replanner
// reservam unidades no mesmo controlador. Reserva síncrona ANTES do envio;
// tentativa bloqueada não conta, tentativa enviada que falha conta.

export class BudgetController {
  private used = 0;

  constructor(readonly max: number) {
    if (!Number.isSafeInteger(max) || max < 1) {
      throw new ValidationError("maxIterations must be a positive safe integer");
    }
  }

  get count(): number {
    return this.used;
  }

  get remaining(): number {
    return this.max - this.used;
  }

  /**
   * Reserva uma unidade para a próxima tentativa de chamada ao modelo.
   * Lança IterationLimitError antes do envio quando esgotado.
   */
  reserve(): void {
    if (this.used >= this.max) {
      throw new IterationLimitError(this.max);
    }
    this.used += 1;
  }
}
