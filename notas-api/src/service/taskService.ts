import type { Task } from "../domain/task.js";
import { TaskNotFoundError } from "../domain/task.js";
import type { TaskStore } from "../store/taskStore.js";

export type TaskFilter = "all" | "open" | "done";

export class TaskService {
  constructor(private readonly store: TaskStore) {}

  createTask(title: string): Task {
    return this.store.insert(title);
  }

  listTasks(filter: TaskFilter = "all"): Task[] {
    return this.store.list(filter === "all" ? undefined : filter);
  }

  completeTask(id: string): Task {
    const task = this.store.findById(id);
    if (!task) {
      throw new TaskNotFoundError(id);
    }
    if (task.status === "done") {
      return task;
    }
    const completed: Task = { ...task, status: "done" };
    this.store.save(completed);
    return completed;
  }

  removeTask(id: string): void {
    if (!this.store.remove(id)) {
      throw new TaskNotFoundError(id);
    }
  }
}
