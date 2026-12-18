import { describe, expect, it } from 'vite-plus/test';
import { err, ok, type Result } from '../../shared/result.js';
import {
  CompletedTaskSchema,
  FailedTaskSchema,
  CreateTaskInputSchema,
  FailureReasonSchema,
  TaskIdSchema,
  TaskSchema,
  TaskTitleSchema,
  createTask,
  createTaskService,
  isTimestampOrderValid,
  parseTimestamp,
  transition,
  type CreateTaskInput,
  type FailureReason,
  type Task,
  type TaskAction,
  type TaskId,
  type TaskStore,
} from './index.js';

const T0_MS = 1_700_000_000_000;
const T1_MS = T0_MS + 1_000;
const T2_MS = T1_MS + 1_000;
const T0 = parseTimestamp(T0_MS);
const T1 = parseTimestamp(T1_MS);
const T2 = parseTimestamp(T2_MS);
const T1_MINUS_ONE = parseTimestamp(T1_MS - 1);
const TASK_ID = TaskIdSchema.parse('task-1');
const MISSING_ID = TaskIdSchema.parse('missing');

function failureReason(value: string): FailureReason {
  return FailureReasonSchema.parse(value);
}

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
const failed = expectOk(
  transition(running, { type: 'fail', at: T2, reason: failureReason('Checks failed') }),
);

describe('terminal task contracts', () => {
  const base = { id: 'task', title: 'Review', startedAt: T1_MS };
  for (const [status, field, schema] of [
    ['completed', 'completedAt', CompletedTaskSchema],
    ['failed', 'failedAt', FailedTaskSchema],
  ] as const) {
    it(`enforces time order for ${status} through both public schemas`, () => {
      const task = status === 'failed' ? { ...base, status, reason: 'error' } : { ...base, status };
      for (const contract of [schema, TaskSchema]) {
        const invalid = contract.safeParse({ ...task, [field]: T1_MS - 1 });
        expect(invalid.error?.issues[0]?.path).toEqual([field]);
        for (const at of [T1_MS, T2_MS]) {
          const validTask = { ...task, [field]: at };
          expect(contract.parse(validTask)).toEqual(validTask);
        }
      }
    });
  }
});

describe('task contracts', () => {
  it('validates each state shape and the terminal-time invariant', () => {
    const validPayloads: readonly unknown[] = [
      { id: 'task-1', title: 'Write README', status: 'pending' },
      { id: 'task-1', title: 'Write README', status: 'running', startedAt: T1_MS },
      {
        id: 'task-1',
        title: 'Write README',
        status: 'completed',
        startedAt: T1_MS,
        completedAt: T2_MS,
      },
      {
        id: 'task-1',
        title: 'Write README',
        status: 'failed',
        startedAt: T1_MS,
        failedAt: T2_MS,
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
        startedAt: T1_MS,
        completedAt: T0_MS,
      },
      {
        id: 'task-1',
        title: 'Write README',
        status: 'failed',
        startedAt: T1_MS,
        failedAt: T0_MS,
        reason: 'Checks failed',
      },
      { id: 'task-1', title: 'Write README', status: 'pending', unexpected: true },
      {
        id: 'task-1',
        title: 'Write README',
        status: 'failed',
        startedAt: T1_MS,
        failedAt: T2_MS,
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

  it('uses one timestamp ordering invariant for schema and domain calls', () => {
    expect(isTimestampOrderValid(T0, T0)).toBe(true);
    expect(isTimestampOrderValid(T0, T1)).toBe(true);
    expect(isTimestampOrderValid(T1, T0)).toBe(false);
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

  it('freezes domain objects and rejects runtime mutation attempts', () => {
    const parsed = TaskSchema.parse({
      id: 'task-1',
      title: 'Write README',
      status: 'running',
      startedAt: T1_MS,
    });
    const parsedTitle = TaskTitleSchema.parse('Tampered');
    for (const task of [pending, running, completed, failed, parsed]) {
      expect(Object.isFrozen(task)).toBe(true);
    }
    expect(Object.isFrozen(parsed)).toBe(true);
    expect(Reflect.set(pending, 'title', parsedTitle)).toBe(false);
    expect(pending.title).toBe('Write README');
  });

  it('rejects every disallowed transition without mutating the task', () => {
    const invalidCases: readonly {
      readonly task: Task;
      readonly action: TaskAction;
      readonly to: 'running' | 'completed' | 'failed';
    }[] = [
      { task: pending, action: { type: 'complete', at: T1 }, to: 'completed' },
      { task: pending, action: { type: 'fail', at: T1, reason: failureReason('x') }, to: 'failed' },
      { task: running, action: { type: 'start', at: T2 }, to: 'running' },
      { task: completed, action: { type: 'start', at: T2 }, to: 'running' },
      { task: completed, action: { type: 'complete', at: T2 }, to: 'completed' },
      {
        task: completed,
        action: { type: 'fail', at: T2, reason: failureReason('x') },
        to: 'failed',
      },
      { task: failed, action: { type: 'start', at: T2 }, to: 'running' },
      { task: failed, action: { type: 'complete', at: T2 }, to: 'completed' },
      {
        task: failed,
        action: { type: 'fail', at: T2, reason: failureReason('x') },
        to: 'failed',
      },
    ];

    for (const example of invalidCases) {
      const snapshot = JSON.stringify(example.task);
      expect(expectErr(transition(example.task, example.action))).toEqual({
        code: 'task/invalid-transition',
        taskId: TASK_ID,
        from: example.task.status,
        to: example.to,
      });
      expect(JSON.stringify(example.task)).toBe(snapshot);
    }
  });

  it('allows same-instant terminal transitions and rejects time moving backwards', () => {
    for (const action of [
      { type: 'complete', at: T1 },
      { type: 'fail', at: T1, reason: failureReason('Failed immediately') },
    ] satisfies readonly TaskAction[]) {
      expect(expectOk(transition(running, action)), `same-instant ${action.type}`).toMatchObject({
        status: action.type === 'complete' ? 'completed' : 'failed',
        startedAt: T1,
      });
    }

    for (const action of [
      { type: 'complete', at: T1_MINUS_ONE },
      { type: 'fail', at: T1_MINUS_ONE, reason: failureReason('Too early') },
    ] satisfies readonly TaskAction[]) {
      expect(expectErr(transition(running, action))).toEqual({
        code: 'task/invalid-time-order',
        taskId: TASK_ID,
        startedAt: T1,
        attemptedAt: T1_MINUS_ONE,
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
    expect(expectOk(service.get(TASK_ID))).toEqual(pending);
    expect(expectOk(service.list())).toEqual([pending]);

    expect(expectOk(service.apply(TASK_ID, { type: 'start', at: T1 }))).toEqual(running);
    expect(expectOk(service.apply(TASK_ID, { type: 'complete', at: T2 }))).toEqual(completed);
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
      taskId: TASK_ID,
    });
    expect(expectOk(service.get(TASK_ID))).toEqual(pending);

    expect(expectErr(service.get(MISSING_ID))).toEqual({
      code: 'task/not-found',
      taskId: MISSING_ID,
    });
    expect(expectErr(service.apply(MISSING_ID, { type: 'start', at: T1 }))).toEqual({
      code: 'task/not-found',
      taskId: MISSING_ID,
    });

    expect(expectOk(service.apply(TASK_ID, { type: 'start', at: T1 }))).toEqual(running);
    expect(expectErr(service.apply(TASK_ID, { type: 'start', at: T2 }))).toEqual({
      code: 'task/invalid-transition',
      taskId: TASK_ID,
      from: 'running',
      to: 'running',
    });
    expect(store.tasks.get(TASK_ID)).toEqual(running);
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
    expect(unreadable.get(TASK_ID)).toEqual(err({ code: 'task/storage-failed', operation: 'get' }));
    expect(unreadable.apply(TASK_ID, { type: 'start', at: T1 })).toEqual(
      err({ code: 'task/storage-failed', operation: 'get' }),
    );
    expect(unreadable.list()).toEqual(ok([]));

    const saveFailureStore: TaskStore = {
      get: (id) => ok(id === TASK_ID ? running : undefined),
      list: () => err({ code: 'task-store/failure', operation: 'list' }),
      save: () => err({ code: 'task-store/failure', operation: 'save' }),
    };
    const unwritable = createTaskService(saveFailureStore);

    expect(unwritable.create(parseInput({ id: 'task-new', title: 'Another task' }))).toEqual(
      err({ code: 'task/storage-failed', operation: 'save' }),
    );
    expect(unwritable.apply(TASK_ID, { type: 'complete', at: T2 })).toEqual(
      err({ code: 'task/storage-failed', operation: 'save' }),
    );
    expect(unwritable.list()).toEqual(err({ code: 'task/storage-failed', operation: 'list' }));
  });
});
