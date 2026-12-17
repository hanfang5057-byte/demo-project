import { runCli, type CliIo } from './adapters/cli.js';
import { MemoryTaskStore } from './adapters/memory-task-store.js';
import { systemClock } from './adapters/system-clock.js';
import { createTaskService } from './modules/task/index.js';

const DEMO_BATCH: readonly string[] = [
  'create',
  'demo-1',
  'Draft the API contract',
  '--',
  'start',
  'demo-1',
  '--',
  'complete',
  'demo-1',
  '--',
  'create',
  'demo-2',
  'Run release checks',
  '--',
  'start',
  'demo-2',
  '--',
  'fail',
  'demo-2',
  'Lint gate failed',
  '--',
  'show',
  'demo-1',
  '--',
  'show',
  'demo-2',
  '--',
  'list',
];

const io: CliIo = {
  write(text) {
    process.stdout.write(text);
  },
  writeError(text) {
    process.stderr.write(text);
  },
};

const store = new MemoryTaskStore();
const service = createTaskService(store);
const argv = process.argv.slice(2);

process.exitCode = runCli(argv.length > 0 ? argv : DEMO_BATCH, service, io, systemClock);
