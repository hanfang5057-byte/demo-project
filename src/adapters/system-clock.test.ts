import { describe, expect, it, vi } from 'vite-plus/test';
import { parseTimestamp } from '../modules/task/index.js';
import { systemClock } from './system-clock.js';

describe('systemClock', () => {
  it('parses the current system time into a validated Timestamp', () => {
    const now = 1_700_000_000_000;
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(now);
    try {
      const timestamp = systemClock();
      expect(timestamp).toBe(parseTimestamp(now));
    } finally {
      nowSpy.mockRestore();
    }
  });
});
