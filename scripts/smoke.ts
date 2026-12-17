import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'dist/main.mjs');

function runCli(args: readonly string[]): {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
} {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' },
  });
  return {
    status: result.status,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function lineAt(lines: readonly string[], index: number): string {
  const line = lines[index];
  if (line === undefined) {
    throw new Error(`Expected output line ${index + 1}, but found only ${lines.length} lines.`);
  }
  return line;
}

function outputLines(stdout: string): readonly string[] {
  return stdout.trimEnd().split('\n');
}

const demo = runCli([]);
assert.equal(demo.status, 0, `built demo failed: ${demo.stderr}`);
assert.equal(demo.stderr, '');
const demoLines = outputLines(demo.stdout);
assert.equal(demoLines.length, 9);
const demoCreated = lineAt(demoLines, 0);
const demoRunning = lineAt(demoLines, 1);
const demoCompleted = lineAt(demoLines, 2);
const secondRunning = lineAt(demoLines, 4);
const demoFailed = lineAt(demoLines, 5);
assert.equal(
  demoCreated,
  JSON.stringify({ id: 'demo-1', title: 'Draft the API contract', status: 'pending' }),
);
assert.match(demoRunning, /"id":"demo-1"/);
assert.match(demoRunning, /"status":"running"/);
assert.match(demoRunning, /"startedAt":\d+/);
assert.match(demoCompleted, /"status":"completed"/);
assert.match(demoCompleted, /"completedAt":\d+/);
assert.match(secondRunning, /"id":"demo-2"/);
assert.match(demoFailed, /"status":"failed"/);
assert.match(demoFailed, /"reason":"Lint gate failed"/);
assert.equal(lineAt(demoLines, 6), demoCompleted);
assert.equal(lineAt(demoLines, 7), demoFailed);
assert.equal(lineAt(demoLines, 8), `[${demoCompleted},${demoFailed}]`);

const custom = runCli([
  'create',
  'smoke-task',
  'Smoke test',
  '--',
  'start',
  'smoke-task',
  '--',
  'complete',
  'smoke-task',
  '--',
  'show',
  'smoke-task',
  '--',
  'list',
]);
assert.equal(custom.status, 0, `custom batch failed: ${custom.stderr}`);
assert.equal(custom.stderr, '');
const customLines = outputLines(custom.stdout);
assert.equal(customLines.length, 5);
assert.equal(
  lineAt(customLines, 0),
  JSON.stringify({ id: 'smoke-task', title: 'Smoke test', status: 'pending' }),
);
assert.match(lineAt(customLines, 1), /"status":"running"/);
assert.match(lineAt(customLines, 2), /"status":"completed"/);
assert.equal(lineAt(customLines, 3), lineAt(customLines, 2));
assert.equal(lineAt(customLines, 4), `[${lineAt(customLines, 2)}]`);

const invalid = runCli(['create', 'INVALID ID', '   ']);
assert.equal(invalid.status, 2);
assert.equal(invalid.stdout, '');
assert.match(invalid.stderr, /^Invalid command:/);

process.stdout.write(
  'Built CLI smoke test passed: demo lifecycle, custom batch and invalid input.\n',
);
