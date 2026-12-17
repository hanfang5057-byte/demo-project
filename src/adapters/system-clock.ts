import { parseTimestamp, type Timestamp } from '../modules/task/index.js';

export function systemClock(): Timestamp {
  return parseTimestamp(Date.now());
}
