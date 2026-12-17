import { z } from 'zod';
import {
  FailureReasonSchema,
  TaskIdSchema,
  TaskTitleSchema,
  type TaskError,
  type TaskService,
  type Timestamp,
} from '../modules/task/index.js';
import { err, ok, type Result } from '../shared/result.js';

export interface CliIo {
  write(text: string): void;
  writeError(text: string): void;
}

const CreateCommandSchema = z
  .tuple([z.literal('create'), TaskIdSchema, TaskTitleSchema])
  .transform(([, id, title]) => ({ type: 'create' as const, id, title }));

const StartCommandSchema = z
  .tuple([z.literal('start'), TaskIdSchema])
  .transform(([, id]) => ({ type: 'start' as const, id }));

const CompleteCommandSchema = z
  .tuple([z.literal('complete'), TaskIdSchema])
  .transform(([, id]) => ({ type: 'complete' as const, id }));

const FailCommandSchema = z
  .tuple([z.literal('fail'), TaskIdSchema, FailureReasonSchema])
  .transform(([, id, reason]) => ({ type: 'fail' as const, id, reason }));

const ShowCommandSchema = z
  .tuple([z.literal('show'), TaskIdSchema])
  .transform(([, id]) => ({ type: 'show' as const, id }));

const ListCommandSchema = z.tuple([z.literal('list')]).transform(() => ({ type: 'list' as const }));

const CliBatchSchema = z
  .array(
    z.union([
      CreateCommandSchema,
      StartCommandSchema,
      CompleteCommandSchema,
      FailCommandSchema,
      ShowCommandSchema,
      ListCommandSchema,
    ]),
  )
  .min(1)
  .max(100);

type CliCommand = z.output<typeof CliBatchSchema>[number];

export const CLI_USAGE = [
  'Usage:',
  '  node dist/main.mjs [create <id> <title>] -- [start <id>] -- [complete <id>]',
  '                   [-- [fail <id> <reason>]] [-- [show <id>]] [-- [list]]',
  '  node dist/main.mjs    # runs the built-in in-memory walkthrough',
  '',
  'Separate commands with --. Each command runs against the same in-memory store.',
].join('\n');

function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.map(String).join('.');
      return path.length > 0 ? `${path}: ${issue.message}` : issue.message;
    })
    .join('; ');
}

/**
 * Parses untrusted command-line arguments into a batch of commands.
 * Every argument is validated by Zod before an adapter calls the domain.
 */
export function parseCliBatch(argv: readonly string[]): Result<readonly CliCommand[], string> {
  const segments: string[][] = [];
  let current: string[] = [];

  for (const argument of argv) {
    if (argument === '--') {
      segments.push(current);
      current = [];
    } else {
      current.push(argument);
    }
  }
  segments.push(current);

  const parsed = CliBatchSchema.safeParse(segments);
  if (!parsed.success) {
    return err(formatIssues(parsed.error));
  }
  return ok(parsed.data);
}

function report<T>(result: Result<T, TaskError>, io: CliIo): number {
  if (!result.ok) {
    io.writeError(`${JSON.stringify({ error: result.error })}\n`);
    return 1;
  }
  io.write(`${JSON.stringify(result.value)}\n`);
  return 0;
}

function runCommand(
  command: CliCommand,
  service: TaskService,
  io: CliIo,
  clock: () => Timestamp,
): number {
  switch (command.type) {
    case 'create':
      return report(service.create({ id: command.id, title: command.title }), io);
    case 'start':
      return report(service.apply(command.id, { type: 'start', at: clock() }), io);
    case 'complete':
      return report(service.apply(command.id, { type: 'complete', at: clock() }), io);
    case 'fail':
      return report(
        service.apply(command.id, { type: 'fail', at: clock(), reason: command.reason }),
        io,
      );
    case 'show':
      return report(service.get(command.id), io);
    case 'list':
      return report(service.list(), io);
  }
}

/**
 * Runs a validated command batch. Exit codes: 0 success, 1 business/storage
 * failure, 2 invalid external input.
 */
export function runCli(
  argv: readonly string[],
  service: TaskService,
  io: CliIo,
  clock: () => Timestamp,
): number {
  const parsed = parseCliBatch(argv);
  if (!parsed.ok) {
    io.writeError(`Invalid command: ${parsed.error}\n${CLI_USAGE}\n`);
    return 2;
  }

  for (const command of parsed.value) {
    const exitCode = runCommand(command, service, io, clock);
    if (exitCode !== 0) {
      return exitCode;
    }
  }
  return 0;
}
