import { randomUUID } from "node:crypto";
import type { Task, TaskStatus } from "../domain/task.js";

export interface TaskStore {
  insert(title: string): Task;
  list(status?: TaskStatus): Task[];
  findById(id: string): Task | undefined;
  save(task: Task): void;
  remove(id: string): boolean;
}

export class InMemoryTaskStore implements TaskStore {
  private tasks: Task[] = [];

  insert(title: string): Task {
    const task: Task = { id: randomUUID(), title, status: "open" };
    this.tasks.push(task);
    return { ...task };
  }

  list(status?: TaskStatus): Task[] {
    return this.tasks
      .filter((task) => status === undefined || task.status === status)
      .map((task) => ({ ...task }));
  }

  findById(id: string): Task | undefined {
    const found = this.tasks.find((task) => task.id === id);
    return found ? { ...found } : undefined;
  }

  save(task: Task): void {
    const index = this.tasks.findIndex((stored) => stored.id === task.id);
    if (index >= 0) {
      this.tasks[index] = { ...task };
    }
  }

  remove(id: string): boolean {
    const index = this.tasks.findIndex((task) => task.id === id);
    if (index < 0) {
      return false;
    }
    this.tasks.splice(index, 1);
    return true;
  }
}
