import { describe, expect, it } from 'vite-plus/test';
import type { Result } from '../shared/result.js';
import { createTaskService, parseTimestamp, type Timestamp } from '../modules/task/index.js';
import { parseCliBatch, runCli, type CliIo } from './cli.js';
import { MemoryTaskStore } from './memory-task-store.js';

const T0_MS = 1_700_000_000_000;
const T0 = parseTimestamp(T0_MS);

function createIo(): {
  readonly io: CliIo;
  readonly stdout: () => string;
  readonly stderr: () => string;
} {
  let out = '';
  let error = '';
  return {
    io: {
      write(text) {
        out += text;
      },
      writeError(text) {
        error += text;
      },
    },
    stdout: () => out,
    stderr: () => error,
  };
}

describe('CLI input adapter', () => {
  it('validates and normalizes a command batch before execution', () => {
    const parsed = parseCliBatch([
      'create',
      ' task-7 ',
      '  Ship the demo  ',
      '--',
      'start',
      'task-7',
      '--',
      'fail',
      'task-7',
      '  Checks failed  ',
      '--',
      'show',
      'task-7',
      '--',
      'list',
    ]);

    expect(expectOk(parsed)).toEqual([
      { type: 'create', id: 'task-7', title: 'Ship the demo' },
      { type: 'start', id: 'task-7' },
      { type: 'fail', id: 'task-7', reason: 'Checks failed' },
      { type: 'show', id: 'task-7' },
      { type: 'list' },
    ]);

    const tooManyCommands = Array.from({ length: 101 }, (_, index) =>
      index === 0 ? ['list'] : ['--', 'list'],
    ).flat();
    for (const invalid of [
      [],
      ['create', 'task-7'],
      ['start', 'task-7', 'unexpected'],
      ['fail', 'task-7', '   '],
      ['unknown'],
      ['list', '--', 'bad-command'],
      tooManyCommands,
    ]) {
      expect(parseCliBatch(invalid).ok).toBe(false);
    }
  });

  it('runs the full batch against one store and writes one JSON document per command', () => {
    const capture = createIo();
    let now = T0_MS;
    const clock = (): Timestamp => {
      now += 1;
      return parseTimestamp(now);
    };
    const exitCode = runCli(
      [
        'create',
        'task-7',
        'Ship the demo',
        '--',
        'start',
        'task-7',
        '--',
        'complete',
        'task-7',
        '--',
        'list',
      ],
      createTaskService(new MemoryTaskStore()),
      capture.io,
      clock,
    );

    expect(exitCode).toBe(0);
    expect(capture.stderr()).toBe('');
    expect(capture.stdout().trimEnd().split('\n')).toEqual([
      JSON.stringify({ id: 'task-7', title: 'Ship the demo', status: 'pending' }),
      JSON.stringify({
        id: 'task-7',
        title: 'Ship the demo',
        status: 'running',
        startedAt: T0_MS + 1,
      }),
      JSON.stringify({
        id: 'task-7',
        title: 'Ship the demo',
        status: 'completed',
        startedAt: T0_MS + 1,
        completedAt: T0_MS + 2,
      }),
      JSON.stringify([
        {
          id: 'task-7',
          title: 'Ship the demo',
          status: 'completed',
          startedAt: T0_MS + 1,
          completedAt: T0_MS + 2,
        },
      ]),
    ]);
  });

  it('returns distinct exit codes for invalid input and domain errors', () => {
    const invalidCapture = createIo();
    const invalidCode = runCli(
      ['create', 'task-7'],
      createTaskService(new MemoryTaskStore()),
      invalidCapture.io,
      () => T0,
    );
    expect(invalidCode).toBe(2);
    expect(invalidCapture.stdout()).toBe('');
    expect(invalidCapture.stderr()).toContain('Invalid command:');
    expect(invalidCapture.stderr()).toContain('Usage:');

    const domainCapture = createIo();
    const domainCode = runCli(
      ['start', 'missing'],
      createTaskService(new MemoryTaskStore()),
      domainCapture.io,
      () => T0,
    );
    expect(domainCode).toBe(1);
    expect(domainCapture.stdout()).toBe('');
    expect(domainCapture.stderr()).toBe(
      `${JSON.stringify({ error: { code: 'task/not-found', taskId: 'missing' } })}\n`,
    );
  });

  it('supports fail and show commands in one batch', () => {
    const capture = createIo();
    let now = T0_MS;
    const exitCode = runCli(
      [
        'create',
        'task-8',
        'Ship failure path',
        '--',
        'start',
        'task-8',
        '--',
        'fail',
        'task-8',
        'Checks failed',
        '--',
        'show',
        'task-8',
      ],
      createTaskService(new MemoryTaskStore()),
      capture.io,
      () => {
        now += 1;
        return parseTimestamp(now);
      },
    );

    const failedTask = {
      id: 'task-8',
      title: 'Ship failure path',
      status: 'failed',
      startedAt: T0_MS + 1,
      failedAt: T0_MS + 2,
      reason: 'Checks failed',
    };
    expect(exitCode).toBe(0);
    expect(capture.stderr()).toBe('');
    expect(capture.stdout().trimEnd().split('\n')).toEqual([
      JSON.stringify({ id: 'task-8', title: 'Ship failure path', status: 'pending' }),
      JSON.stringify({
        id: 'task-8',
        title: 'Ship failure path',
        status: 'running',
        startedAt: T0_MS + 1,
      }),
      JSON.stringify(failedTask),
      JSON.stringify(failedTask),
    ]);
  });

  it('stops a batch at the first domain error without executing later commands', () => {
    const capture = createIo();
    const exitCode = runCli(
      [
        'create',
        'task-9',
        'First task',
        '--',
        'start',
        'missing',
        '--',
        'create',
        'task-10',
        'Must not run',
        '--',
        'list',
      ],
      createTaskService(new MemoryTaskStore()),
      capture.io,
      () => T0,
    );

    expect(exitCode).toBe(1);
    expect(capture.stdout().trimEnd().split('\n')).toEqual([
      JSON.stringify({ id: 'task-9', title: 'First task', status: 'pending' }),
    ]);
    expect(capture.stderr()).toBe(
      `${JSON.stringify({ error: { code: 'task/not-found', taskId: 'missing' } })}\n`,
    );
  });
});

function expectOk<T, E>(result: Result<T, E>): T {
  if (!result.ok) {
    throw new Error(`Expected ok, received: ${JSON.stringify(result.error)}`);
  }
  return result.value;
}
