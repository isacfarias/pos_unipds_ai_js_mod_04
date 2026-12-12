import { z } from "zod";

export const createTaskInputSchema = z.object({
  title: z.string().trim().min(1).max(100),
});

export const listTasksFilterSchema = z
  .enum(["all", "open", "done"])
  .default("all");

export const taskIdSchema = z.string().trim().min(1);

export type CreateTaskInput = z.infer<typeof createTaskInputSchema>;
export type ListTasksFilter = z.infer<typeof listTasksFilterSchema>;
