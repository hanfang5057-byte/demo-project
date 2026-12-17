import { describe, expect, it } from 'vite-plus/test';
import type { Result } from '../shared/result.js';
import {
  CreateTaskInputSchema,
  TaskIdSchema,
  TaskTitleSchema,
  createTask,
  type CreateTaskInput,
  type Task,
  type TaskId,
} from '../modules/task/index.js';
import { MemoryTaskStore } from './memory-task-store.js';

type Mutable<T> = T extends object ? { -readonly [K in keyof T]: T[K] } : T;

function expectOk<T, E>(result: Result<T, E>): T {
  if (!result.ok) {
    throw new Error(`Expected ok, received: ${JSON.stringify(result.error)}`);
  }
  return result.value;
}

function testInput(): CreateTaskInput {
  const parsed = CreateTaskInputSchema.safeParse({ id: 'task-1', title: 'Write README' });
  if (!parsed.success) {
    throw new Error('Test input must satisfy CreateTaskInputSchema.');
  }
  return parsed.data;
}

describe('MemoryTaskStore', () => {
  it('stores a frozen snapshot instead of the caller reference', () => {
    const store = new MemoryTaskStore();
    const callerDraft: Mutable<Task> = { ...createTask(testInput()) };
    const taskId: TaskId = TaskIdSchema.parse('task-1');

    expectOk(store.save(callerDraft));
    callerDraft.title = TaskTitleSchema.parse('Changed by caller');

    const loaded = expectOk(store.get(taskId));
    const listed = expectOk(store.list());
    const listedTask = listed[0];
    if (listedTask === undefined) {
      throw new Error('Expected one stored task.');
    }

    expect(loaded?.title).toBe('Write README');
    expect(listedTask.title).toBe('Write README');
    expect(Object.isFrozen(loaded)).toBe(true);
    expect(Object.isFrozen(listedTask)).toBe(true);
    expect(Reflect.set(listedTask, 'title', TaskTitleSchema.parse('Tampered'))).toBe(false);
    expect(listedTask.title).toBe('Write README');
  });

  it('returns fresh snapshots on each read without exposing stored references', () => {
    const store = new MemoryTaskStore();
    const taskId: TaskId = TaskIdSchema.parse('task-1');
    expectOk(store.save(createTask(testInput())));

    const first = expectOk(store.get(taskId));
    const second = expectOk(store.get(taskId));
    const firstList = expectOk(store.list());
    const secondList = expectOk(store.list());

    expect(first).not.toBe(second);
    expect(firstList).not.toBe(secondList);
    expect(first).toBeDefined();
    expect(firstList[0]).not.toBe(secondList[0]);
  });
});
