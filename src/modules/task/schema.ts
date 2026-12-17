import { z } from 'zod';

export const TaskIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9_-]*$/, 'Use lowercase letters, digits, underscores or hyphens.');

export const TaskTitleSchema = z.string().trim().min(1).max(120);

export const FailureReasonSchema = z.string().trim().min(1).max(280);

export const TimestampSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

export const TaskStatusSchema = z.enum(['pending', 'running', 'completed', 'failed']);

const taskBaseFields = {
  id: TaskIdSchema,
  title: TaskTitleSchema,
};

export const PendingTaskSchema = z
  .object({
    ...taskBaseFields,
    status: z.literal('pending'),
  })
  .strict();

export const RunningTaskSchema = z
  .object({
    ...taskBaseFields,
    status: z.literal('running'),
    startedAt: TimestampSchema,
  })
  .strict();

export const CompletedTaskSchema = z
  .object({
    ...taskBaseFields,
    status: z.literal('completed'),
    startedAt: TimestampSchema,
    completedAt: TimestampSchema,
  })
  .strict();

export const FailedTaskSchema = z
  .object({
    ...taskBaseFields,
    status: z.literal('failed'),
    startedAt: TimestampSchema,
    failedAt: TimestampSchema,
    reason: FailureReasonSchema,
  })
  .strict();

export const TaskSchema = z
  .discriminatedUnion('status', [
    PendingTaskSchema,
    RunningTaskSchema,
    CompletedTaskSchema,
    FailedTaskSchema,
  ])
  .superRefine((task, context) => {
    if (task.status === 'completed' && task.completedAt < task.startedAt) {
      context.addIssue({
        code: 'custom',
        path: ['completedAt'],
        message: 'completedAt must not be earlier than startedAt.',
      });
    }

    if (task.status === 'failed' && task.failedAt < task.startedAt) {
      context.addIssue({
        code: 'custom',
        path: ['failedAt'],
        message: 'failedAt must not be earlier than startedAt.',
      });
    }
  });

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

export type TaskId = z.infer<typeof TaskIdSchema>;
export type TaskTitle = z.infer<typeof TaskTitleSchema>;
export type FailureReason = z.infer<typeof FailureReasonSchema>;
export type Timestamp = z.infer<typeof TimestampSchema>;
export type TaskStatus = z.infer<typeof TaskStatusSchema>;
export type PendingTask = z.infer<typeof PendingTaskSchema>;
export type RunningTask = z.infer<typeof RunningTaskSchema>;
export type CompletedTask = z.infer<typeof CompletedTaskSchema>;
export type FailedTask = z.infer<typeof FailedTaskSchema>;
export type Task = z.infer<typeof TaskSchema>;
export type CreateTaskInput = z.infer<typeof CreateTaskInputSchema>;
export type TaskAction = z.infer<typeof TaskActionSchema>;
