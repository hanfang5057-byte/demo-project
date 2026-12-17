import type { Task, TaskId, TaskStore, TaskStoreFailure } from '../modules/task/index.js';
import { ok, type Result } from '../shared/result.js';

export class MemoryTaskStore implements TaskStore {
  readonly #tasks = new Map<TaskId, Task>();

  get(id: TaskId): Result<Task | undefined, TaskStoreFailure> {
    const task = this.#tasks.get(id);
    return ok(task === undefined ? undefined : snapshotTask(task));
  }

  list(): Result<readonly Task[], TaskStoreFailure> {
    return ok([...this.#tasks.values()].map(snapshotTask));
  }

  save(task: Task): Result<void, TaskStoreFailure> {
    this.#tasks.set(task.id, snapshotTask(task));
    return ok(undefined);
  }
}

function snapshotTask(task: Task): Task {
  return Object.freeze({ ...task });
}
