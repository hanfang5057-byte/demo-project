import { z } from 'zod';

export const TaskIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9_-]*$/, 'Use lowercase letters, digits, underscores or hyphens.')
  .brand<'TaskId'>();

export const TaskTitleSchema = z.string().trim().min(1).max(120).brand<'TaskTitle'>();

export const FailureReasonSchema = z.string().trim().min(1).max(280).brand<'FailureReason'>();

export const TimestampSchema = z
  .number()
  .int()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER)
  .brand<'Timestamp'>();

export const TaskStatusSchema = z.enum(['pending', 'running', 'completed', 'failed']);

export type TaskIdInput = z.input<typeof TaskIdSchema>;
export type TaskId = z.output<typeof TaskIdSchema>;
export type TaskTitleInput = z.input<typeof TaskTitleSchema>;
export type TaskTitle = z.output<typeof TaskTitleSchema>;
export type FailureReasonInput = z.input<typeof FailureReasonSchema>;
export type FailureReason = z.output<typeof FailureReasonSchema>;
export type TimestampInput = z.input<typeof TimestampSchema>;
export type Timestamp = z.output<typeof TimestampSchema>;
export type TaskStatus = z.output<typeof TaskStatusSchema>;

/**
 * The single authority for the task timestamp ordering invariant.
 * Both TaskSchema and transition() call this function.
 */
export function isTimestampOrderValid(startedAt: Timestamp, finishedAt: Timestamp): boolean {
  return finishedAt >= startedAt;
}

/** Parse a number produced inside the process (for example Date.now()) into a domain timestamp. */
export function parseTimestamp(value: TimestampInput): Timestamp {
  return TimestampSchema.parse(value);
}

const taskBaseFields = {
  id: TaskIdSchema,
  title: TaskTitleSchema,
};

export const PendingTaskSchema = z
  .object({
    ...taskBaseFields,
    status: z.literal('pending'),
  })
  .strict()
  .readonly();

export const RunningTaskSchema = z
  .object({
    ...taskBaseFields,
    status: z.literal('running'),
    startedAt: TimestampSchema,
  })
  .strict()
  .readonly();

export const CompletedTaskSchema = z
  .object({
    ...taskBaseFields,
    status: z.literal('completed'),
    startedAt: TimestampSchema,
    completedAt: TimestampSchema,
  })
  .strict()
  .readonly();

export const FailedTaskSchema = z
  .object({
    ...taskBaseFields,
    status: z.literal('failed'),
    startedAt: TimestampSchema,
    failedAt: TimestampSchema,
    reason: FailureReasonSchema,
  })
  .strict()
  .readonly();

export const TaskSchema = z
  .discriminatedUnion('status', [
    PendingTaskSchema,
    RunningTaskSchema,
    CompletedTaskSchema,
    FailedTaskSchema,
  ])
  .superRefine((task, context) => {
    if (task.status === 'completed' && !isTimestampOrderValid(task.startedAt, task.completedAt)) {
      context.addIssue({
        code: 'custom',
        path: ['completedAt'],
        message: 'completedAt must not be earlier than startedAt.',
      });
    }

    if (task.status === 'failed' && !isTimestampOrderValid(task.startedAt, task.failedAt)) {
      context.addIssue({
        code: 'custom',
        path: ['failedAt'],
        message: 'failedAt must not be earlier than startedAt.',
      });
    }
  })
  .readonly();

export const CreateTaskInputSchema = z
  .object({
    id: TaskIdSchema,
    title: TaskTitleSchema,
  })
  .strict();

export const TaskActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start'), at: TimestampSchema }).strict(),
  z.object({ type: z.literal('complete'), at: TimestampSchema }).strict(),
  z
    .object({
      type: z.literal('fail'),
      at: TimestampSchema,
      reason: FailureReasonSchema,
    })
    .strict(),
]);

export type PendingTask = z.output<typeof PendingTaskSchema>;
export type RunningTask = z.output<typeof RunningTaskSchema>;
export type CompletedTask = z.output<typeof CompletedTaskSchema>;
export type FailedTask = z.output<typeof FailedTaskSchema>;
export type TaskInput = z.input<typeof TaskSchema>;
export type Task = z.output<typeof TaskSchema>;
export type CreateTaskInputRaw = z.input<typeof CreateTaskInputSchema>;
export type CreateTaskInput = z.output<typeof CreateTaskInputSchema>;
export type TaskActionInput = z.input<typeof TaskActionSchema>;
export type TaskAction = z.output<typeof TaskActionSchema>;
