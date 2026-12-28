import { z } from "zod";

// Fonte canônica: specs/001-reasoning-core/data-model.md (Service, Alert, Incident).

export const ISO_UTC_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

export const isoUtcSchema = z
  .string()
  .regex(ISO_UTC_PATTERN, "expected ISO 8601 UTC timestamp ending in Z")
  .refine((value) => !Number.isNaN(Date.parse(value)), "invalid date");

export const serviceIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "service id must be a stable slug");

export const severitySchema = z.enum(["low", "medium", "high", "critical"]);
export const tierSchema = z.enum(["critical", "high", "medium", "low"]);
export const alertStatusSchema = z.enum(["firing", "resolved"]);
export const incidentStatusSchema = z.enum(["open", "resolved"]);
export const incidentStatusFilterSchema = z.enum(["open", "resolved", "all"]);

export const serviceSchema = z.strictObject({
  id: serviceIdSchema,
  name: z.string().trim().min(1).max(120),
  tier: tierSchema,
});

export const alertSchema = z.strictObject({
  id: z.string().min(1).max(128),
  serviceId: serviceIdSchema,
  description: z.string().trim().min(1).max(1000),
  severity: severitySchema,
  status: alertStatusSchema,
  createdAt: isoUtcSchema,
});

export const incidentSchema = z
  .strictObject({
    id: z.uuid(),
    title: z.string().trim().min(1).max(200),
    serviceId: serviceIdSchema,
    severity: severitySchema,
    status: incidentStatusSchema,
    createdAt: isoUtcSchema,
    resolvedAt: isoUtcSchema.nullable(),
    summary: z.string().trim().min(1).max(1000).nullable(),
  })
  .superRefine((incident, ctx) => {
    if (incident.status === "resolved" && incident.resolvedAt === null) {
      ctx.addIssue({
        code: "custom",
        path: ["resolvedAt"],
        message: "resolved incident requires resolvedAt",
      });
    }
    if (incident.status === "resolved" && incident.summary === null) {
      ctx.addIssue({
        code: "custom",
        path: ["summary"],
        message: "resolved incident requires summary",
      });
    }
    if (incident.status === "open" && incident.resolvedAt !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["resolvedAt"],
        message: "open incident cannot have resolvedAt",
      });
    }
    if (incident.status === "open" && incident.summary !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["summary"],
        message: "open incident cannot have summary",
      });
    }
  });

export const runbookSchema = z.strictObject({
  id: z.string().min(1).max(128),
  serviceId: serviceIdSchema,
  title: z.string().trim().min(1).max(200),
  steps: z.array(z.string().trim().min(1).max(500)).min(1),
});

export type Severity = z.infer<typeof severitySchema>;
export type Tier = z.infer<typeof tierSchema>;
export type AlertStatus = z.infer<typeof alertStatusSchema>;
export type IncidentStatus = z.infer<typeof incidentStatusSchema>;
export type IncidentStatusFilter = z.infer<typeof incidentStatusFilterSchema>;
export type Service = z.infer<typeof serviceSchema>;
export type Alert = z.infer<typeof alertSchema>;
export type Incident = z.infer<typeof incidentSchema>;
export type Runbook = z.infer<typeof runbookSchema>;
