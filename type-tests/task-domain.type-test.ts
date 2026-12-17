import {
  FailureReasonSchema,
  TaskIdSchema,
  TaskTitleSchema,
  parseTimestamp,
  type CreateTaskInput,
  type FailureReason,
  type Task,
  type TaskAction,
  type TaskId,
  type TaskTitle,
  type Timestamp,
} from '../src/modules/task/index.js';

declare const rawString: string;
declare const rawNumber: number;

const validId: TaskId = TaskIdSchema.parse('task-1');
const validTitle: TaskTitle = TaskTitleSchema.parse('Write README');
const validReason: FailureReason = FailureReasonSchema.parse('Checks failed');
const validTimestamp: Timestamp = parseTimestamp(1_700_000_000_000);
const validTask: Task = { id: validId, title: validTitle, status: 'pending' };

export const validInput: CreateTaskInput = { id: validId, title: validTitle };
export const validAction: TaskAction = { type: 'start', at: validTimestamp };
export const validReasonValue: FailureReason = validReason;

// @ts-expect-error: an unvalidated string cannot enter the domain as a TaskId
export const invalidId: TaskId = rawString;
// @ts-expect-error: an unvalidated string cannot enter the domain as a TaskTitle
export const invalidTitle: TaskTitle = rawString;
// @ts-expect-error: an unvalidated string cannot enter the domain as a FailureReason
export const invalidReason: FailureReason = rawString;
// @ts-expect-error: an unvalidated number cannot enter the domain as a Timestamp
export const invalidTimestamp: Timestamp = rawNumber;
// @ts-expect-error: a raw object cannot bypass branded fields at the service input boundary
export const invalidInput: CreateTaskInput = { id: rawString, title: validTitle };
// @ts-expect-error: a raw action timestamp is not a validated Timestamp
export const invalidAction: TaskAction = { type: 'start', at: rawNumber };

export function mutateReadonlyTask(): void {
  // @ts-expect-error: domain task fields are readonly
  validTask.title = validTitle;
  // @ts-expect-error: domain task status is readonly
  validTask.status = 'running';
}
