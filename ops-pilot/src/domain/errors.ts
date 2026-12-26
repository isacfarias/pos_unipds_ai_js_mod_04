// Erros de domínio — traduzidos na borda (CLI). Códigos públicos conforme
// specs/001-reasoning-core/contracts/reasoning-and-cli.md.

export class DomainError extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
    this.code = code;
  }
}

export class ValidationError extends DomainError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("VALIDATION_ERROR", message, options);
  }
}

export class ServiceNotFoundError extends DomainError {
  constructor(serviceId: string) {
    super("SERVICE_NOT_FOUND", `service not found: ${serviceId}`);
  }
}

export class IncidentNotFoundError extends DomainError {
  constructor(incidentId: string) {
    super("INCIDENT_NOT_FOUND", `incident not found: ${incidentId}`);
  }
}

export class StoreError extends DomainError {
  constructor(message: string) {
    super("STORE_ERROR", message);
  }
}

export class SeedConflictError extends DomainError {
  constructor(message: string) {
    super("SEED_CONFLICT", message);
  }
}

export class ConfigurationError extends DomainError {
  constructor(message: string) {
    super("CONFIGURATION_ERROR", message);
  }
}

export class ModelUnavailableError extends DomainError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("MODEL_UNAVAILABLE", message, options);
  }
}

export class ModelTimeoutError extends DomainError {
  constructor(message = "model request timed out", options?: { cause?: unknown }) {
    super("MODEL_TIMEOUT", message, options);
  }
}

export class ModelOutputInvalidError extends DomainError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("MODEL_OUTPUT_INVALID", message, options);
  }
}

export class IterationLimitError extends DomainError {
  constructor(maxIterations: number) {
    super("ITERATION_LIMIT", `model call budget exhausted (${maxIterations})`);
  }
}

export class StepLimitError extends DomainError {
  constructor(maxSteps: number) {
    super("STEP_LIMIT", `plan step limit reached (${maxSteps})`);
  }
}

export class UnknownStrategyError extends DomainError {
  constructor(name: string) {
    super("STRATEGY_NOT_FOUND", `unknown strategy: ${name}`);
  }
}

export class ExecutionCancelledError extends DomainError {
  constructor(message = "execution cancelled") {
    super("EXECUTION_CANCELLED", message);
  }
}

export interface SanitizedError {
  code: string;
  message: string;
}

// Nunca expõe payload de SDK, stack ou segredos: só código e mensagem pública.
export function sanitizeError(error: unknown): SanitizedError {
  if (error instanceof DomainError) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof Error) {
    return { code: "INTERNAL_ERROR", message: "internal error" };
  }
  return { code: "INTERNAL_ERROR", message: "internal error" };
}
