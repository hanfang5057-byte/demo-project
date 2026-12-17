import type { Task, TaskId, TaskStore, TaskStoreFailure } from '../modules/task/index.js';
import { ok, type Result } from '../shared/result.js';

export class MemoryTaskStore implements TaskStore {
  readonly #tasks = new Map<TaskId, Task>();

  get(id: TaskId): Result<Task | undefined, TaskStoreFailure> {
    return ok(this.#tasks.get(id));
  }

  list(): Result<readonly Task[], TaskStoreFailure> {
    return ok([...this.#tasks.values()]);
  }

  save(task: Task): Result<void, TaskStoreFailure> {
    this.#tasks.set(task.id, task);
    return ok(undefined);
  }
}
