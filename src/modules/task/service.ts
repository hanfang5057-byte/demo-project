import { err, ok, type Result } from '../../shared/result.js';
import {
  type CreateTaskInput,
  type PendingTask,
  type Task,
  type TaskAction,
  type TaskId,
  type TaskStatus,
  type Timestamp,
} from './schema.js';

export type TaskStoreOperation = 'get' | 'list' | 'save';

export interface TaskStoreFailure {
  readonly code: 'task-store/failure';
  readonly operation: TaskStoreOperation;
}

export interface TaskStore {
  get(id: TaskId): Result<Task | undefined, TaskStoreFailure>;
  list(): Result<readonly Task[], TaskStoreFailure>;
  save(task: Task): Result<void, TaskStoreFailure>;
}

export interface TaskAlreadyExistsError {
  readonly code: 'task/already-exists';
  readonly taskId: TaskId;
}

export interface TaskNotFoundError {
  readonly code: 'task/not-found';
  readonly taskId: TaskId;
}

export interface InvalidTaskTransitionError {
  readonly code: 'task/invalid-transition';
  readonly taskId: TaskId;
  readonly from: TaskStatus;
  readonly to: Exclude<TaskStatus, 'pending'>;
}

export interface TaskTimeOrderError {
  readonly code: 'task/invalid-time-order';
  readonly taskId: TaskId;
  readonly startedAt: Timestamp;
  readonly attemptedAt: Timestamp;
}

export interface TaskStorageError {
  readonly code: 'task/storage-failed';
  readonly operation: TaskStoreOperation;
}

export type TaskTransitionError = InvalidTaskTransitionError | TaskTimeOrderError;

export type TaskError =
  | TaskAlreadyExistsError
  | TaskNotFoundError
  | TaskTransitionError
  | TaskStorageError;

export interface TaskService {
  create(input: CreateTaskInput): Result<Task, TaskError>;
  get(id: TaskId): Result<Task, TaskError>;
  list(): Result<readonly Task[], TaskError>;
  apply(id: TaskId, action: TaskAction): Result<Task, TaskError>;
}

export function createTask(input: CreateTaskInput): PendingTask {
  return { id: input.id, title: input.title, status: 'pending' };
}

function actionStatus(action: TaskAction): Exclude<TaskStatus, 'pending'> {
  switch (action.type) {
    case 'start':
      return 'running';
    case 'complete':
      return 'completed';
    case 'fail':
      return 'failed';
  }
}

function invalidTransition(
  task: Task,
  to: Exclude<TaskStatus, 'pending'>,
): InvalidTaskTransitionError {
  return {
    code: 'task/invalid-transition',
    taskId: task.id,
    from: task.status,
    to,
  };
}

function invalidTimeOrder(
  taskId: TaskId,
  startedAt: Timestamp,
  attemptedAt: Timestamp,
): TaskTimeOrderError {
  return {
    code: 'task/invalid-time-order',
    taskId,
    startedAt,
    attemptedAt,
  };
}

/**
 * The single transition function for the task lifecycle.
 *
 * pending -> running -> completed
 *                    -> failed
 */
export function transition(task: Task, action: TaskAction): Result<Task, TaskTransitionError> {
  switch (task.status) {
    case 'pending':
      if (action.type === 'start') {
        return ok({ ...task, status: 'running', startedAt: action.at });
      }
      return err(invalidTransition(task, actionStatus(action)));

    case 'running':
      switch (action.type) {
        case 'start':
          return err(invalidTransition(task, 'running'));
        case 'complete':
          if (action.at < task.startedAt) {
            return err(invalidTimeOrder(task.id, task.startedAt, action.at));
          }
          return ok({ ...task, status: 'completed', completedAt: action.at });
        case 'fail':
          if (action.at < task.startedAt) {
            return err(invalidTimeOrder(task.id, task.startedAt, action.at));
          }
          return ok({
            ...task,
            status: 'failed',
            failedAt: action.at,
            reason: action.reason,
          });
      }

    case 'completed':
      return err(invalidTransition(task, actionStatus(action)));
    case 'failed':
      return err(invalidTransition(task, actionStatus(action)));
  }
}

function storageError(operation: TaskStoreOperation): TaskStorageError {
  return { code: 'task/storage-failed', operation };
}

function readFailure(operation: TaskStoreOperation): Result<never, TaskStorageError> {
  return err(storageError(operation));
}

export function createTaskService(store: TaskStore): TaskService {
  return {
    create(input) {
      const existing = store.get(input.id);
      if (!existing.ok) {
        return readFailure(existing.error.operation);
      }
      if (existing.value !== undefined) {
        return err({ code: 'task/already-exists', taskId: input.id });
      }

      const task = createTask(input);
      const saved = store.save(task);
      if (!saved.ok) {
        return readFailure(saved.error.operation);
      }
      return ok(task);
    },

    get(id) {
      const found = store.get(id);
      if (!found.ok) {
        return readFailure(found.error.operation);
      }
      if (found.value === undefined) {
        return err({ code: 'task/not-found', taskId: id });
      }
      return ok(found.value);
    },

    list() {
      const tasks = store.list();
      if (!tasks.ok) {
        return readFailure(tasks.error.operation);
      }
      return ok(tasks.value);
    },

    apply(id, action) {
      const found = store.get(id);
      if (!found.ok) {
        return readFailure(found.error.operation);
      }
      if (found.value === undefined) {
        return err({ code: 'task/not-found', taskId: id });
      }

      const next = transition(found.value, action);
      if (!next.ok) {
        return next;
      }

      const saved = store.save(next.value);
      if (!saved.ok) {
        return readFailure(saved.error.operation);
      }
      return next;
    },
  };
}
