import { describe, expect, it } from 'vite-plus/test';
import { err, ok, type Result } from '../../shared/result.js';
import {
  CreateTaskInputSchema,
  TaskSchema,
  createTask,
  createTaskService,
  transition,
  type CreateTaskInput,
  type Task,
  type TaskAction,
  type TaskId,
  type TaskStore,
} from './index.js';

const T0 = 1_700_000_000_000;
const T1 = T0 + 1_000;
const T2 = T1 + 1_000;

function expectOk<T, E>(result: Result<T, E>): T {
  if (!result.ok) {
    throw new Error(`Expected ok, received: ${JSON.stringify(result.error)}`);
  }
  return result.value;
}

function expectErr<T, E>(result: Result<T, E>): E {
  if (result.ok) {
    throw new Error(`Expected err, received: ${JSON.stringify(result.value)}`);
  }
  return result.error;
}

function parseInput(raw: unknown): CreateTaskInput {
  const parsed = CreateTaskInputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid test input: ${JSON.stringify(parsed.error.issues)}`);
  }
  return parsed.data;
}

interface TestStore extends TaskStore {
  readonly tasks: Map<TaskId, Task>;
}

function createStore(): TestStore {
  const tasks = new Map<TaskId, Task>();
  return {
    tasks,
    get(id) {
      return ok(tasks.get(id));
    },
    list() {
      return ok([...tasks.values()]);
    },
    save(task) {
      tasks.set(task.id, task);
      return ok(undefined);
    },
  };
}

const input = parseInput({ id: 'task-1', title: '  Write README  ' });
const pending = createTask(input);
const running = expectOk(transition(pending, { type: 'start', at: T1 }));
const completed = expectOk(transition(running, { type: 'complete', at: T2 }));
const failed = expectOk(transition(running, { type: 'fail', at: T2, reason: 'Checks failed' }));

describe('task contracts', () => {
  it('validates each state shape and the terminal-time invariant', () => {
    const validPayloads: readonly unknown[] = [
      { id: 'task-1', title: 'Write README', status: 'pending' },
      { id: 'task-1', title: 'Write README', status: 'running', startedAt: T1 },
      {
        id: 'task-1',
        title: 'Write README',
        status: 'completed',
        startedAt: T1,
        completedAt: T2,
      },
      {
        id: 'task-1',
        title: 'Write README',
        status: 'failed',
        startedAt: T1,
        failedAt: T2,
        reason: 'Checks failed',
      },
    ];
    for (const candidate of validPayloads) {
      expect(TaskSchema.safeParse(candidate).success).toBe(true);
    }

    const invalidPayloads: readonly unknown[] = [
      { id: 'task-1', title: 'Write README', status: 'completed' },
      {
        id: 'task-1',
        title: 'Write README',
        status: 'completed',
        startedAt: T1,
        completedAt: T0,
      },
      {
        id: 'task-1',
        title: 'Write README',
        status: 'failed',
        startedAt: T1,
        failedAt: T0,
        reason: 'Checks failed',
      },
      { id: 'task-1', title: 'Write README', status: 'pending', unexpected: true },
      {
        id: 'task-1',
        title: 'Write README',
        status: 'failed',
        startedAt: T1,
        failedAt: T2,
        reason: '   ',
      },
      { id: 'task-1', title: 'Write README', status: 'waiting' },
    ];
    for (const candidate of invalidPayloads) {
      expect(TaskSchema.safeParse(candidate).success).toBe(false);
    }
  });

  it('normalizes valid external creation input and rejects malformed input', () => {
    expect(parseInput({ id: ' task-7 ', title: '  Ship the demo  ' })).toEqual({
      id: 'task-7',
      title: 'Ship the demo',
    });

    const invalidInputs: readonly unknown[] = [
      { id: 'task 7', title: 'Ship the demo' },
      { id: 'task-7', title: '   ' },
      { id: 42, title: 'Ship the demo' },
      { id: 'task-7', title: 'Ship the demo', owner: 'someone' },
      null,
      'not-an-object',
    ];
    for (const candidate of invalidInputs) {
      expect(CreateTaskInputSchema.safeParse(candidate).success).toBe(false);
    }
  });
});

describe('createTask and transition', () => {
  it('creates a pending task without inventing transition data', () => {
    expect(pending).toEqual({
      id: 'task-1',
      title: 'Write README',
      status: 'pending',
    });
  });

  it('supports the allowed lifecycle paths and leaves the input unchanged', () => {
    expect(running).toEqual({
      id: 'task-1',
      title: 'Write README',
      status: 'running',
      startedAt: T1,
    });
    expect(completed).toEqual({
      id: 'task-1',
      title: 'Write README',
      status: 'completed',
      startedAt: T1,
      completedAt: T2,
    });
    expect(failed).toEqual({
      id: 'task-1',
      title: 'Write README',
      status: 'failed',
      startedAt: T1,
      failedAt: T2,
      reason: 'Checks failed',
    });

    expect(pending).toEqual({
      id: 'task-1',
      title: 'Write README',
      status: 'pending',
    });
    expect(running.status).toBe('running');
    expect(completed).not.toBe(running);
  });

  it('rejects every disallowed transition without mutating the task', () => {
    const invalidCases: readonly {
      readonly task: Task;
      readonly action: TaskAction;
      readonly to: 'running' | 'completed' | 'failed';
    }[] = [
      { task: pending, action: { type: 'complete', at: T1 }, to: 'completed' },
      { task: pending, action: { type: 'fail', at: T1, reason: 'x' }, to: 'failed' },
      { task: running, action: { type: 'start', at: T2 }, to: 'running' },
      { task: completed, action: { type: 'start', at: T2 }, to: 'running' },
      { task: completed, action: { type: 'complete', at: T2 }, to: 'completed' },
      { task: completed, action: { type: 'fail', at: T2, reason: 'x' }, to: 'failed' },
      { task: failed, action: { type: 'start', at: T2 }, to: 'running' },
      { task: failed, action: { type: 'complete', at: T2 }, to: 'completed' },
      { task: failed, action: { type: 'fail', at: T2, reason: 'x' }, to: 'failed' },
    ];

    for (const example of invalidCases) {
      const snapshot = JSON.stringify(example.task);
      expect(expectErr(transition(example.task, example.action))).toEqual({
        code: 'task/invalid-transition',
        taskId: example.task.id,
        from: example.task.status,
        to: example.to,
      });
      expect(JSON.stringify(example.task)).toBe(snapshot);
    }
  });

  it('allows same-instant terminal transitions and rejects time moving backwards', () => {
    for (const action of [
      { type: 'complete', at: T1 },
      { type: 'fail', at: T1, reason: 'Failed immediately' },
    ] satisfies readonly TaskAction[]) {
      expect(expectOk(transition(running, action)), `same-instant ${action.type}`).toMatchObject({
        status: action.type === 'complete' ? 'completed' : 'failed',
        startedAt: T1,
      });
    }

    for (const action of [
      { type: 'complete', at: T1 - 1 },
      { type: 'fail', at: T1 - 1, reason: 'Too early' },
    ] satisfies readonly TaskAction[]) {
      expect(expectErr(transition(running, action))).toEqual({
        code: 'task/invalid-time-order',
        taskId: 'task-1',
        startedAt: T1,
        attemptedAt: T1 - 1,
      });
    }
    expect(running).toEqual({
      id: 'task-1',
      title: 'Write README',
      status: 'running',
      startedAt: T1,
    });
  });
});

describe('createTaskService', () => {
  it('creates, reads, lists and persists transitions through the injected store', () => {
    const store = createStore();
    const service = createTaskService(store);

    expect(expectOk(service.create(input))).toEqual(pending);
    expect(expectOk(service.get('task-1'))).toEqual(pending);
    expect(expectOk(service.list())).toEqual([pending]);

    expect(expectOk(service.apply('task-1', { type: 'start', at: T1 }))).toEqual(running);
    expect(expectOk(service.apply('task-1', { type: 'complete', at: T2 }))).toEqual(completed);
    expect(expectOk(service.list())).toEqual([completed]);
    expect(store.tasks.size).toBe(1);
  });

  it('rejects duplicates and missing ids without corrupting stored state', () => {
    const store = createStore();
    const service = createTaskService(store);
    expectOk(service.create(input));

    expect(
      expectErr(service.create(parseInput({ id: 'task-1', title: 'Replacement title' }))),
    ).toEqual({
      code: 'task/already-exists',
      taskId: 'task-1',
    });
    expect(expectOk(service.get('task-1'))).toEqual(pending);

    expect(expectErr(service.get('missing'))).toEqual({
      code: 'task/not-found',
      taskId: 'missing',
    });
    expect(expectErr(service.apply('missing', { type: 'start', at: T1 }))).toEqual({
      code: 'task/not-found',
      taskId: 'missing',
    });

    expect(expectOk(service.apply('task-1', { type: 'start', at: T1 }))).toEqual(running);
    expect(expectErr(service.apply('task-1', { type: 'start', at: T2 }))).toEqual({
      code: 'task/invalid-transition',
      taskId: 'task-1',
      from: 'running',
      to: 'running',
    });
    expect(store.tasks.get('task-1')).toEqual(running);
  });

  it('maps store failures to structured errors for every operation', () => {
    const readFailureStore: TaskStore = {
      get: () => err({ code: 'task-store/failure', operation: 'get' }),
      list: () => ok([]),
      save: () => err({ code: 'task-store/failure', operation: 'save' }),
    };
    const unreadable = createTaskService(readFailureStore);

    expect(unreadable.create(input)).toEqual(
      err({ code: 'task/storage-failed', operation: 'get' }),
    );
    expect(unreadable.get('task-1')).toEqual(
      err({ code: 'task/storage-failed', operation: 'get' }),
    );
    expect(unreadable.apply('task-1', { type: 'start', at: T1 })).toEqual(
      err({ code: 'task/storage-failed', operation: 'get' }),
    );
    expect(unreadable.list()).toEqual(ok([]));

    const saveFailureStore: TaskStore = {
      get: (id) => ok(id === 'task-1' ? running : undefined),
      list: () => err({ code: 'task-store/failure', operation: 'list' }),
      save: () => err({ code: 'task-store/failure', operation: 'save' }),
    };
    const unwritable = createTaskService(saveFailureStore);

    expect(unwritable.create(parseInput({ id: 'task-new', title: 'Another task' }))).toEqual(
      err({ code: 'task/storage-failed', operation: 'save' }),
    );
    expect(unwritable.apply('task-1', { type: 'complete', at: T2 })).toEqual(
      err({ code: 'task/storage-failed', operation: 'save' }),
    );
    expect(unwritable.list()).toEqual(err({ code: 'task/storage-failed', operation: 'list' }));
  });
});
