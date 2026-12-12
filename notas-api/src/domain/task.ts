export type TaskStatus = "open" | "done";

export interface Task {
  id: string;
  title: string;
  status: TaskStatus;
}

export class TaskNotFoundError extends Error {
  constructor(id: string) {
    super(`Tarefa nao encontrada: ${id}`);
    this.name = "TaskNotFoundError";
  }
}
