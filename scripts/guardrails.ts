import { execFileSync, spawn } from 'node:child_process';
import {
  cpSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VP = path.join(ROOT, 'node_modules/.bin/vp');
const TSC = path.join(ROOT, 'node_modules/.bin/tsc');
const DEPCRUISE = path.join(ROOT, 'node_modules/.bin/depcruise');
const COPY_DIRECTORIES = ['src', 'scripts', 'type-tests'];
const COPY_FILES = [
  'package.json',
  'tsconfig.json',
  'vite.config.ts',
  '.dependency-cruiser.cjs',
  'stryker.config.json',
  '.gitignore',
  '.node-version',
  'pnpm-workspace.yaml',
];
const DIRECTIVE = {
  oxlint: ['oxlint', 'disable'].join('-'),
  eslint: ['eslint', 'disable'].join('-'),
  tsIgnore: ['@ts', 'ignore'].join('-'),
  tsNoCheck: ['@ts', 'nocheck'].join('-'),
  tsExpectError: ['@ts', 'expect-error'].join('-'),
} as const;
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

interface CommandResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly output: string;
}

interface Probe {
  readonly id: string;
  readonly category: string;
  readonly run: () => Promise<void>;
}

interface WorkspaceOptions {
  readonly nodeModules?: boolean;
}

interface ReviewFixture {
  readonly id: number;
  readonly login: string;
  readonly state: string;
  readonly commitId: string;
  readonly submittedAt: string;
}

function cleanOutput(value: string): string {
  return value.replace(ANSI, '').trim();
}

function environment(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    ...process.env,
    DIFF_BASE: '',
    GITHUB_TOKEN: '',
    GITHUB_REPOSITORY: '',
    GITHUB_API_URL: '',
    PR_NUMBER: '',
    PR_HEAD_SHA: '',
    PR_LABELS: '',
    ...extra,
  };
}

function runCommand(
  command: string,
  args: readonly string[],
  cwd: string,
  extraEnv: Record<string, string> = {},
): CommandResult {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    env: environment(extraEnv),
    maxBuffer: 32 * 1024 * 1024,
    timeout: 120_000,
  });
  const stdout = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  const spawnError = result.error === undefined ? '' : `\nspawn error: ${result.error.message}`;
  return {
    status: result.status,
    stdout,
    stderr,
    output: cleanOutput(`${stdout}\n${stderr}${spawnError}`),
  };
}

function runCommandAsync(
  command: string,
  args: readonly string[],
  cwd: string,
  extraEnv: Record<string, string> = {},
): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: environment(extraEnv),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, 120_000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const timeoutNote = timedOut ? '\nspawn timeout' : '';
      resolve({
        status: timedOut ? null : code,
        stdout,
        stderr,
        output: cleanOutput(`${stdout}\n${stderr}${timeoutNote}`),
      });
    });
  });
}

function writeFile(workspace: string, relativeFile: string, content: string): void {
  const target = path.join(workspace, relativeFile);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content, 'utf8');
}

function appendFile(workspace: string, relativeFile: string, content: string): void {
  const target = path.join(workspace, relativeFile);
  writeFileSync(target, `${readFileSync(target, 'utf8')}${content}`, 'utf8');
}

function createWorkspace(id: string, options: WorkspaceOptions = {}): string {
  const workspace = mkdtempSync(path.join(tmpdir(), `demo-project-guardrails-${id}-`));
  for (const directory of COPY_DIRECTORIES) {
    cpSync(path.join(ROOT, directory), path.join(workspace, directory), { recursive: true });
  }
  for (const file of COPY_FILES) {
    copyFileSync(path.join(ROOT, file), path.join(workspace, file));
  }
  if (options.nodeModules !== false) {
    symlinkSync(path.join(ROOT, 'node_modules'), path.join(workspace, 'node_modules'), 'dir');
  }
  return workspace;
}

function inWorkspace(
  id: string,
  options: WorkspaceOptions,
  action: (workspace: string) => void,
): Promise<void> {
  const workspace = createWorkspace(id, options);
  try {
    action(workspace);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
  return Promise.resolve();
}

async function inWorkspaceAsync(
  id: string,
  options: WorkspaceOptions,
  action: (workspace: string) => Promise<void>,
): Promise<void> {
  const workspace = createWorkspace(id, options);
  try {
    await action(workspace);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

function failure(message: string, result?: CommandResult): Error {
  const details = result === undefined ? '' : `\n--- output ---\n${result.output.slice(-7000)}`;
  return new Error(`${message}${details}`);
}

function expectSuccess(result: CommandResult, label: string): void {
  if (result.status !== 0) {
    throw failure(`${label}: expected exit 0, received ${String(result.status)}`, result);
  }
}

function expectFailure(
  result: CommandResult,
  expected: readonly (string | RegExp)[],
  label: string,
): void {
  if (result.status === null || result.status === 0) {
    throw failure(
      `${label}: expected a failing exit code, received ${String(result.status)}`,
      result,
    );
  }
  for (const token of expected) {
    const matched =
      typeof token === 'string' ? result.output.includes(token) : token.test(result.output);
    if (!matched) {
      throw failure(`${label}: expected diagnostic ${String(token)} was not present`, result);
    }
  }
}

function expectOutput(result: CommandResult, expected: readonly string[], label: string): void {
  for (const token of expected) {
    if (!result.output.includes(token)) {
      throw failure(`${label}: expected output "${token}" was not present`, result);
    }
  }
}

function expectNoOutput(result: CommandResult, forbidden: readonly string[], label: string): void {
  for (const token of forbidden) {
    if (result.output.includes(token)) {
      throw failure(`${label}: output unexpectedly contained "${token}"`, result);
    }
  }
}

function git(workspace: string, args: readonly string[]): string {
  return execFileSync(
    'git',
    ['-c', 'user.name=Guardrail Probe', '-c', 'user.email=guardrail@example.invalid', ...args],
    {
      cwd: workspace,
      encoding: 'utf8',
      env: environment(),
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  ).trim();
}

interface PolicyWorkspace {
  readonly workspace: string;
  readonly base: string;
  readonly head: string;
}

function initPolicyWorkspace(workspace: string): PolicyWorkspace {
  git(workspace, ['init', '-q']);
  git(workspace, ['add', '-A']);
  git(workspace, ['commit', '-q', '-m', 'guardrail baseline']);
  return { workspace, base: git(workspace, ['rev-parse', 'HEAD']), head: '' };
}

function commitPolicyChange(context: PolicyWorkspace, message: string): PolicyWorkspace {
  git(context.workspace, ['add', '-A']);
  git(context.workspace, ['commit', '-q', '-m', message]);
  return {
    workspace: context.workspace,
    base: context.base,
    head: git(context.workspace, ['rev-parse', 'HEAD']),
  };
}

function writeCoverage(
  workspace: string,
  entries: readonly {
    readonly file: string;
    readonly start: number;
    readonly end: number;
    readonly hits: number;
  }[],
): void {
  const coverage: Record<string, unknown> = {};
  for (const entry of entries) {
    const absolutePath = path.join(realpathSync(workspace), entry.file);
    coverage[absolutePath] = {
      path: absolutePath,
      statementMap: {
        '0': {
          start: { line: entry.start, column: 0 },
          end: { line: entry.end, column: 0 },
        },
      },
      s: { '0': entry.hits },
    };
  }
  mkdirSync(path.join(workspace, 'coverage'), { recursive: true });
  writeFileSync(
    path.join(workspace, 'coverage/coverage-final.json'),
    JSON.stringify(coverage),
    'utf8',
  );
}

function runPolicy(workspace: string, extraEnv: Record<string, string>): CommandResult {
  return runCommand(
    process.execPath,
    [path.join(workspace, 'scripts/check-pr-quality.ts')],
    workspace,
    extraEnv,
  );
}

function runPolicyAsync(
  workspace: string,
  extraEnv: Record<string, string>,
): Promise<CommandResult> {
  return runCommandAsync(
    process.execPath,
    [path.join(workspace, 'scripts/check-pr-quality.ts')],
    workspace,
    extraEnv,
  );
}

function policyEnv(
  base: string,
  head?: string,
  extra: Record<string, string> = {},
): Record<string, string> {
  return {
    DIFF_BASE: base,
    ...(head === undefined ? {} : { PR_HEAD_SHA: head }),
    ...extra,
  };
}

function addCommentChange(context: PolicyWorkspace): PolicyWorkspace {
  appendFile(
    context.workspace,
    'src/modules/task/service.ts',
    '\n// Guardrail policy probe: comment-only production change.\n',
  );
  return commitPolicyChange(context, 'guardrail comment-only production change');
}

function addTestFileChange(workspace: string): void {
  appendFile(workspace, 'src/modules/task/service.test.ts', '\n// Guardrail policy probe.\n');
}

function addExecutableChange(context: PolicyWorkspace): PolicyWorkspace {
  appendFile(
    context.workspace,
    'src/shared/result.ts',
    '\nexport function guardrailUncovered(): number {\n  return 1;\n}\n',
  );
  addTestFileChange(context.workspace);
  return commitPolicyChange(context, 'guardrail executable production change');
}

function review(
  id: number,
  login: string,
  state: string,
  commitId: string,
  submittedAt: string,
): ReviewFixture {
  return { id, login, state, commitId, submittedAt };
}

async function withMockReviews<T>(
  reviews: readonly ReviewFixture[],
  action: (apiUrl: string, requests: string[]) => T | Promise<T>,
): Promise<T> {
  const requests: string[] = [];
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    requests.push(
      `${request.method ?? ''} ${request.url ?? ''} ${request.headers.authorization ?? ''}`,
    );
    response.writeHead(200, {
      'content-type': 'application/json',
      connection: 'close',
    });
    response.end(
      JSON.stringify(
        reviews.map((entry) => ({
          id: entry.id,
          user: { login: entry.login },
          state: entry.state,
          commit_id: entry.commitId,
          submitted_at: entry.submittedAt,
        })),
      ),
    );
  });
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    server.close();
    throw new Error('Could not determine mock GitHub server address.');
  }
  try {
    return await action(`http://127.0.0.1:${address.port}`, requests);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error === undefined || error === null) {
          resolve();
        } else {
          reject(error);
        }
      });
    });
  }
}

const probeTypeIllegalAssignment: Probe = {
  id: 'type-illegal-assignment',
  category: 'type',
  async run() {
    await inWorkspace('type-illegal-assignment', {}, (workspace) => {
      writeFile(
        workspace,
        'src/guardrail-type-probe.ts',
        "export const guardrailInvalidAssignment: number = 'not a number';\n",
      );
      const result = runCommand(TSC, ['--noEmit'], workspace);
      expectFailure(result, ['TS2322', 'not assignable'], 'typecheck illegal assignment');
    });
  },
};

const probeTypeExplicitAny: Probe = {
  id: 'type-explicit-any',
  category: 'type',
  async run() {
    await inWorkspace('type-explicit-any', {}, (workspace) => {
      writeFile(workspace, 'src/guardrail-any-probe.ts', 'export const guardrailAny: any = 1;\n');
      const result = runCommand(VP, ['lint', 'src/guardrail-any-probe.ts'], workspace);
      expectFailure(result, ['typescript(no-explicit-any)'], 'lint explicit any');
    });
  },
};

const probeTypeNonNullAssertion: Probe = {
  id: 'type-non-null-assertion',
  category: 'type',
  async run() {
    await inWorkspace('type-non-null-assertion', {}, (workspace) => {
      writeFile(
        workspace,
        'src/guardrail-non-null-probe.ts',
        'export function guardrailLength(value?: string): number {\n  return value!.length;\n}\n',
      );
      const result = runCommand(VP, ['lint', 'src/guardrail-non-null-probe.ts'], workspace);
      expectFailure(result, ['typescript(no-non-null-assertion)'], 'lint non-null assertion');
    });
  },
};

const probeTypeUnsafeAssertion: Probe = {
  id: 'type-unsafe-assertion',
  category: 'type',
  async run() {
    await inWorkspace('type-unsafe-assertion', {}, (workspace) => {
      writeFile(
        workspace,
        'src/guardrail-assertion-probe.ts',
        'export function guardrailAssertion(value: unknown): string {\n  return value as string;\n}\n',
      );
      const result = runCommand(VP, ['lint', 'src/guardrail-assertion-probe.ts'], workspace);
      expectFailure(result, ['typescript(no-unsafe-type-assertion)'], 'lint unsafe assertion');
    });
  },
};

const probeDomainUnvalidatedBrand: Probe = {
  id: 'domain-unvalidated-brand',
  category: 'domain',
  async run() {
    await inWorkspace('domain-unvalidated-brand', {}, (workspace) => {
      writeFile(
        workspace,
        'src/modules/task/guardrail-brand-probe.ts',
        "import type { TaskId } from './index.js';\n\nexport const guardrailUnvalidatedId: TaskId = 'unvalidated-id';\n",
      );
      const result = runCommand(TSC, ['--noEmit'], workspace);
      expectFailure(result, ['TS2322', 'TaskId'], 'typecheck unvalidated brand');
    });
  },
};

const probeDomainReadonlyMutation: Probe = {
  id: 'domain-readonly-mutation',
  category: 'domain',
  async run() {
    await inWorkspace('domain-readonly-mutation', {}, (workspace) => {
      writeFile(
        workspace,
        'src/modules/task/guardrail-readonly-probe.ts',
        "import type { Task } from './index.js';\n\nexport function guardrailMutate(task: Task): void {\n  task.title = 'mutated';\n}\n",
      );
      const result = runCommand(TSC, ['--noEmit'], workspace);
      expectFailure(result, ['TS2540', 'read-only property'], 'typecheck readonly mutation');
    });
  },
};

const probeDomainNegativeTypeControls: Probe = {
  id: 'domain-negative-type-controls',
  category: 'domain',
  async run() {
    await inWorkspace('domain-negative-type-controls', {}, (workspace) => {
      const result = runCommand(TSC, ['--noEmit'], workspace);
      expectSuccess(result, 'typecheck active negative type controls');
    });
  },
};

const probeDomainRuntimeFreeze: Probe = {
  id: 'domain-runtime-freeze',
  category: 'domain',
  async run() {
    await inWorkspace('domain-runtime-freeze', {}, (workspace) => {
      writeFile(
        workspace,
        'src/guardrail-domain-runtime.test.ts',
        [
          "import { expect, it } from 'vite-plus/test';",
          "import { CreateTaskInputSchema, TaskTitleSchema, createTask } from './modules/task/index.js';",
          '',
          "it('guardrail: constructors freeze domain objects', () => {",
          "  const input = CreateTaskInputSchema.parse({ id: 'guardrail-freeze', title: 'Guardrail freeze' });",
          '  const task = createTask(input);',
          '  expect(Object.isFrozen(task)).toBe(true);',
          "  expect(Reflect.set(task, 'title', TaskTitleSchema.parse('Tampered'))).toBe(false);",
          "  expect(task.title).toBe('Guardrail freeze');",
          '});',
          '',
        ].join('\n'),
      );
      const result = runCommand(VP, ['test', 'src/guardrail-domain-runtime.test.ts'], workspace);
      expectSuccess(result, 'runtime freeze guardrail test');
      expectOutput(result, ['1 passed'], 'runtime freeze guardrail test');
    });
  },
};

const probeStateMissingBranch: Probe = {
  id: 'state-missing-branch',
  category: 'state',
  async run() {
    await inWorkspace('state-missing-branch', {}, (workspace) => {
      writeFile(
        workspace,
        'src/modules/task/guardrail-state-probe.ts',
        [
          "import type { TaskStatus } from './index.js';",
          '',
          'export function guardrailStateLabel(status: TaskStatus): string {',
          '  switch (status) {',
          "    case 'pending':",
          "      return 'pending';",
          "    case 'running':",
          "      return 'running';",
          "    case 'completed':",
          "      return 'completed';",
          '  }',
          '}',
          '',
        ].join('\n'),
      );
      const result = runCommand(
        VP,
        ['lint', 'src/modules/task/guardrail-state-probe.ts'],
        workspace,
      );
      expectFailure(result, ['switch-exhaustiveness-check'], 'lint missing status branch');
    });
  },
};

const probeStateIllegalTransition: Probe = {
  id: 'state-illegal-transition',
  category: 'state',
  async run() {
    await inWorkspace('state-illegal-transition', {}, (workspace) => {
      writeFile(
        workspace,
        'src/guardrail-state-runtime.test.ts',
        [
          "import { expect, it } from 'vite-plus/test';",
          "import { CreateTaskInputSchema, createTask, parseTimestamp, transition } from './modules/task/index.js';",
          '',
          "it('guardrail: rejects transitions after completion', () => {",
          "  const input = CreateTaskInputSchema.parse({ id: 'guardrail-state', title: 'Guardrail state' });",
          '  const pending = createTask(input);',
          "  const running = transition(pending, { type: 'start', at: parseTimestamp(1700000000000) });",
          "  if (!running.ok) throw new Error('Expected start to succeed.');",
          "  const completed = transition(running.value, { type: 'complete', at: parseTimestamp(1700000001000) });",
          "  if (!completed.ok) throw new Error('Expected complete to succeed.');",
          "  expect(transition(completed.value, { type: 'complete', at: parseTimestamp(1700000002000) })).toEqual({",
          '    ok: false,',
          "    error: { code: 'task/invalid-transition', taskId: input.id, from: 'completed', to: 'completed' },",
          '  });',
          '});',
          '',
        ].join('\n'),
      );
      const result = runCommand(VP, ['test', 'src/guardrail-state-runtime.test.ts'], workspace);
      expectSuccess(result, 'illegal transition guardrail test');
      expectOutput(result, ['1 passed'], 'illegal transition guardrail test');
    });
  },
};

const probeAsyncFloatingPromise: Probe = {
  id: 'async-floating-promise',
  category: 'async',
  async run() {
    await inWorkspace('async-floating-promise', {}, (workspace) => {
      writeFile(
        workspace,
        'src/guardrail-floating-probe.ts',
        [
          'export async function guardrailWork(): Promise<void> {}',
          '',
          'export function guardrailCaller(): void {',
          '  guardrailWork();',
          '}',
          '',
        ].join('\n'),
      );
      const result = runCommand(VP, ['lint', 'src/guardrail-floating-probe.ts'], workspace);
      expectFailure(result, ['typescript(no-floating-promises)'], 'lint floating promise');
    });
  },
};

const probeAsyncVoidPromise: Probe = {
  id: 'async-void-promise',
  category: 'async',
  async run() {
    await inWorkspace('async-void-promise', {}, (workspace) => {
      writeFile(
        workspace,
        'src/guardrail-void-probe.ts',
        [
          'export async function guardrailWork(): Promise<void> {}',
          '',
          'export function guardrailCaller(): void {',
          '  void guardrailWork();',
          '}',
          '',
        ].join('\n'),
      );
      const result = runCommand(VP, ['lint', 'src/guardrail-void-probe.ts'], workspace);
      expectFailure(result, ['typescript(no-floating-promises)'], 'lint void promise');
    });
  },
};

const probeCodingIgnoreDirectives: Probe = {
  id: 'coding-ignore-directives',
  category: 'coding',
  async run() {
    await inWorkspace('coding-ignore-directives', {}, (workspace) => {
      writeFile(
        workspace,
        'src/shared/guardrail-ignore-probe.ts',
        [
          `// ${DIRECTIVE.tsIgnore}`,
          `// ${DIRECTIVE.tsNoCheck}`,
          `// ${DIRECTIVE.tsExpectError}`,
          `// ${DIRECTIVE.oxlint}`,
          `// ${DIRECTIVE.eslint}`,
          'export const guardrailIgnored = 1;',
          '',
        ].join('\n'),
      );
      const result = runCommand(
        process.execPath,
        [path.join(workspace, 'scripts/check-ignore-directives.ts')],
        workspace,
      );
      expectFailure(
        result,
        [
          `forbidden ignore directive "${DIRECTIVE.oxlint}"`,
          `forbidden ignore directive "${DIRECTIVE.eslint}"`,
          `forbidden ignore directive "${DIRECTIVE.tsIgnore}"`,
          `forbidden ignore directive "${DIRECTIVE.tsNoCheck}"`,
          `forbidden ignore directive "${DIRECTIVE.tsExpectError}"`,
          'failed with 5 violation(s)',
        ],
        'ignore-directive guard',
      );
      const lint = runCommand(VP, ['lint', 'src/shared/guardrail-ignore-probe.ts'], workspace);
      expectFailure(
        lint,
        ['typescript(ban-ts-comment)', 'ts-expect-error'],
        'lint type-suppression directives',
      );
    });
  },
};

const probeCodingAllowedTypeNegative: Probe = {
  id: 'coding-allowed-type-negative',
  category: 'coding',
  async run() {
    await inWorkspace('coding-allowed-type-negative', {}, (workspace) => {
      writeFile(
        workspace,
        'type-tests/guardrail-allowed.type-test.ts',
        [
          'const guardrailUnknown: unknown = 1;',
          '',
          `// ${DIRECTIVE.tsExpectError}: guardrail negative type test intentionally rejects unknown to string`,
          'export const guardrailText: string = guardrailUnknown;',
          '',
        ].join('\n'),
      );
      const directives = runCommand(
        process.execPath,
        [path.join(workspace, 'scripts/check-ignore-directives.ts')],
        workspace,
      );
      expectSuccess(directives, 'allowlisted negative type test directive');
      const types = runCommand(TSC, ['--noEmit'], workspace);
      expectSuccess(types, 'allowlisted negative type test typecheck');
    });
  },
};

const probeArchitectureCycle: Probe = {
  id: 'architecture-cycle',
  category: 'architecture',
  async run() {
    await inWorkspace('architecture-cycle', {}, (workspace) => {
      writeFile(
        workspace,
        'src/shared/guardrail-cycle-a.ts',
        "import { guardrailB } from './guardrail-cycle-b.js';\n\nexport const guardrailA = guardrailB + 1;\n",
      );
      writeFile(
        workspace,
        'src/shared/guardrail-cycle-b.ts',
        "import { guardrailA } from './guardrail-cycle-a.js';\n\nexport const guardrailB = guardrailA + 1;\n",
      );
      const result = runCommand(
        DEPCRUISE,
        ['src', '--config', '.dependency-cruiser.cjs'],
        workspace,
      );
      expectFailure(result, ['no-circular'], 'architecture circular dependency');
    });
  },
};

const probeArchitectureCrossModule: Probe = {
  id: 'architecture-cross-module',
  category: 'architecture',
  async run() {
    await inWorkspace('architecture-cross-module', {}, (workspace) => {
      writeFile(
        workspace,
        'src/modules/billing/internal.ts',
        'export const guardrailInternal = 1;\n',
      );
      writeFile(
        workspace,
        'src/modules/billing/index.ts',
        "export { guardrailInternal } from './internal.js';\n",
      );
      writeFile(
        workspace,
        'src/modules/task/guardrail-cross-probe.ts',
        "import { guardrailInternal } from '../billing/internal.js';\n\nexport const guardrailCross = guardrailInternal + 1;\n",
      );
      const result = runCommand(
        DEPCRUISE,
        ['src', '--config', '.dependency-cruiser.cjs'],
        workspace,
      );
      expectFailure(result, ['cross-module-public-entry-only'], 'architecture cross-module import');
    });
  },
};

const probeSideEffectImports: Probe = {
  id: 'side-effect-import-aliases',
  category: 'side-effect',
  async run() {
    await inWorkspace('side-effect-import-aliases', {}, (workspace) => {
      writeFile(
        workspace,
        'src/shared/guardrail-import-probe.ts',
        [
          "import fs from 'fs';",
          "import * as readFile from 'node:fs/promises';",
          "import http from 'http';",
          "import https from 'node:https';",
          '',
          'export const guardrailImports = { fs, readFile, http, https };',
          '',
        ].join('\n'),
      );
      const lint = runCommand(VP, ['lint', 'src/shared/guardrail-import-probe.ts'], workspace);
      expectFailure(
        lint,
        ['no-restricted-imports', "'fs'", "'node:fs/promises'", "'http'", "'node:https'"],
        'lint side-effect imports',
      );
      const architecture = runCommand(
        DEPCRUISE,
        ['src', '--config', '.dependency-cruiser.cjs'],
        workspace,
      );
      expectFailure(
        architecture,
        ['business-cannot-import-side-effect-core'],
        'architecture side-effect imports',
      );
    });
  },
};

const probeSideEffectGlobals: Probe = {
  id: 'side-effect-globals',
  category: 'side-effect',
  async run() {
    await inWorkspace('side-effect-globals', {}, (workspace) => {
      writeFile(
        workspace,
        'src/shared/guardrail-globals-probe.ts',
        [
          'export function guardrailGlobals(): unknown {',
          "  const env = process.env['PATH'];",
          '  const time = Date.now();',
          '  const current = new Date();',
          "  const response = fetch('https://example.invalid');",
          "  const socket = new WebSocket('wss://example.invalid');",
          '  const perf = performance.now();',
          '  const randomId = crypto.randomUUID();',
          '  return { env, time, current, response, socket, perf, randomId };',
          '}',
          '',
        ].join('\n'),
      );
      const result = runCommand(VP, ['lint', 'src/shared/guardrail-globals-probe.ts'], workspace);
      expectFailure(
        result,
        [
          'no-restricted-globals',
          "Unexpected use of 'process'",
          "Unexpected use of 'Date'",
          "Unexpected use of 'fetch'",
          "Unexpected use of 'WebSocket'",
          "Unexpected use of 'performance'",
          "Unexpected use of 'crypto'",
        ],
        'lint side-effect globals',
      );
    });
  },
};

const probeSideEffectRandom: Probe = {
  id: 'side-effect-random',
  category: 'side-effect',
  async run() {
    await inWorkspace('side-effect-random', {}, (workspace) => {
      writeFile(
        workspace,
        'src/shared/guardrail-random-probe.ts',
        [
          'export function guardrailRandom(): number {',
          '  return Math.random();',
          '}',
          '',
          'const { random } = Math;',
          '',
          'export function guardrailRandomAlias(): number {',
          '  return random();',
          '}',
          '',
        ].join('\n'),
      );
      const lint = runCommand(VP, ['lint', 'src/shared/guardrail-random-probe.ts'], workspace);
      expectFailure(lint, ['no-restricted-properties', 'Math.random'], 'lint Math.random');
      const boundary = runCommand(
        process.execPath,
        [path.join(workspace, 'scripts/check-business-boundaries.ts')],
        workspace,
      );
      expectFailure(
        boundary,
        ['randomness sources must be injected', 'Math.random and its aliases are forbidden'],
        'boundary randomness alias',
      );
    });
  },
};

const probeSideEffectDynamic: Probe = {
  id: 'side-effect-dynamic-code',
  category: 'side-effect',
  async run() {
    await inWorkspace('side-effect-dynamic-code', {}, (workspace) => {
      writeFile(
        workspace,
        'src/shared/guardrail-dynamic-probe.ts',
        [
          'export function guardrailDynamic(): Promise<unknown> {',
          "  return import('node:fs');",
          '}',
          '',
          'export function guardrailRequire(): unknown {',
          "  return require('node:fs');",
          '}',
          '',
          'export function guardrailEval(): unknown {',
          "  return eval('1 + 1');",
          '}',
          '',
          'export function guardrailFunction(): unknown {',
          "  return new Function('return 1')();",
          '}',
          '',
        ].join('\n'),
      );
      const boundary = runCommand(
        process.execPath,
        [path.join(workspace, 'scripts/check-business-boundaries.ts')],
        workspace,
      );
      expectFailure(
        boundary,
        [
          'dynamic import() is not allowed',
          'require() is not allowed',
          'eval() is not allowed',
          'Function constructor is not allowed',
        ],
        'boundary dynamic code',
      );
      const lint = runCommand(VP, ['lint', 'src/shared/guardrail-dynamic-probe.ts'], workspace);
      expectFailure(lint, ['no-eval', 'no-new-func'], 'lint dynamic code');
    });
  },
};

const probeSideEffectLegalControl: Probe = {
  id: 'side-effect-legal-control',
  category: 'side-effect',
  async run() {
    await inWorkspace('side-effect-legal-control', {}, (workspace) => {
      writeFile(
        workspace,
        'src/shared/guardrail-pure-control.ts',
        [
          'export function guardrailPure(input: number): number {',
          '  return Math.floor(input) + Math.max(0, input - 1);',
          '}',
          '',
        ].join('\n'),
      );
      const lint = runCommand(VP, ['lint', 'src/shared/guardrail-pure-control.ts'], workspace);
      expectSuccess(lint, 'lint pure legal control');
      const boundary = runCommand(
        process.execPath,
        [path.join(workspace, 'scripts/check-business-boundaries.ts')],
        workspace,
      );
      expectSuccess(boundary, 'boundary pure legal control');
      const directives = runCommand(
        process.execPath,
        [path.join(workspace, 'scripts/check-ignore-directives.ts')],
        workspace,
      );
      expectSuccess(directives, 'directive pure legal control');
      const architecture = runCommand(
        DEPCRUISE,
        ['src', '--config', '.dependency-cruiser.cjs'],
        workspace,
      );
      expectSuccess(architecture, 'architecture pure legal control');
    });
  },
};

const probeStorageIsolation: Probe = {
  id: 'storage-reference-isolation',
  category: 'storage',
  async run() {
    await inWorkspace('storage-reference-isolation', {}, (workspace) => {
      writeFile(
        workspace,
        'src/guardrail-storage-isolation.test.ts',
        [
          "import { expect, it } from 'vite-plus/test';",
          "import { MemoryTaskStore } from './adapters/memory-task-store.js';",
          "import { CreateTaskInputSchema, TaskIdSchema, TaskTitleSchema, createTask } from './modules/task/index.js';",
          '',
          "it('guardrail: MemoryTaskStore isolates stored tasks from caller references', () => {",
          "  const id = TaskIdSchema.parse('guardrail-store');",
          "  const input = CreateTaskInputSchema.parse({ id: 'guardrail-store', title: 'Original title' });",
          '  const callerCopy = { ...createTask(input) };',
          '  const store = new MemoryTaskStore();',
          '  const saved = store.save(callerCopy);',
          "  if (!saved.ok) throw new Error('Expected save to succeed.');",
          "  callerCopy.title = TaskTitleSchema.parse('Changed by caller');",
          '  const loaded = store.get(id);',
          "  if (!loaded.ok || loaded.value === undefined) throw new Error('Expected stored task.');",
          "  expect(loaded.value.title).toBe('Original title');",
          '  expect(Object.isFrozen(loaded.value)).toBe(true);',
          "  expect(Reflect.set(loaded.value, 'title', TaskTitleSchema.parse('Tampered'))).toBe(false);",
          "  expect(loaded.value.title).toBe('Original title');",
          '});',
          '',
        ].join('\n'),
      );
      const result = runCommand(VP, ['test', 'src/guardrail-storage-isolation.test.ts'], workspace);
      expectSuccess(result, 'storage isolation guardrail test');
      expectOutput(result, ['1 passed'], 'storage isolation guardrail test');
    });
  },
};

const probeGateFailingTest: Probe = {
  id: 'gate-failing-test',
  category: 'gate',
  async run() {
    await inWorkspace('gate-failing-test', {}, (workspace) => {
      writeFile(
        workspace,
        'src/guardrail-gate-failing.test.ts',
        [
          "import { expect, it } from 'vite-plus/test';",
          '',
          "it('guardrail injected failing test', () => {",
          '  expect(1).toBe(2);',
          '});',
          '',
        ].join('\n'),
      );
      const format = runCommand(VP, ['fmt'], workspace);
      expectSuccess(format, 'format gate probe workspace');
      const result = runCommand(VP, ['run', 'verify'], workspace);
      expectFailure(
        result,
        ['guardrail injected failing test', 'Tests', 'failed'],
        'verify gate with failing test',
      );
    });
  },
};

const probeGateInvalidType: Probe = {
  id: 'gate-invalid-type',
  category: 'gate',
  async run() {
    await inWorkspace('gate-invalid-type', {}, (workspace) => {
      writeFile(
        workspace,
        'src/guardrail-gate-type.ts',
        "export const guardrailGateInvalidType: number = 'invalid';\n",
      );
      const format = runCommand(VP, ['fmt'], workspace);
      expectSuccess(format, 'format gate invalid type workspace');
      const result = runCommand(VP, ['run', 'verify'], workspace);
      expectFailure(result, ['TS2322', '$ tsc --noEmit'], 'verify gate with invalid type');
    });
  },
};

const probeGateIllegalArchitecture: Probe = {
  id: 'gate-illegal-architecture',
  category: 'gate',
  async run() {
    await inWorkspace('gate-illegal-architecture', {}, (workspace) => {
      writeFile(
        workspace,
        'src/modules/billing/internal.ts',
        'export const guardrailInternal = 1;\n',
      );
      writeFile(
        workspace,
        'src/modules/billing/index.ts',
        "export { guardrailInternal } from './internal.js';\n",
      );
      writeFile(
        workspace,
        'src/modules/task/guardrail-gate-cross.ts',
        "import { guardrailInternal } from '../billing/internal.js';\n\nexport const guardrailCross = guardrailInternal + 1;\n",
      );
      const format = runCommand(VP, ['fmt'], workspace);
      expectSuccess(format, 'format gate architecture workspace');
      const result = runCommand(VP, ['run', 'verify'], workspace);
      expectFailure(
        result,
        ['cross-module-public-entry-only', 'depcruise src'],
        'verify gate with illegal architecture',
      );
    });
  },
};

async function approvalPolicyProbe(
  id: string,
  reviewsFor: (head: string, base: string) => readonly ReviewFixture[],
  expectedSuccess: boolean,
  extraEnv: (head: string) => Record<string, string> = () => ({}),
): Promise<void> {
  await inWorkspaceAsync(id, { nodeModules: false }, async (workspace) => {
    const initial = initPolicyWorkspace(workspace);
    const changed = addCommentChange(initial);
    writeCoverage(workspace, [{ file: 'src/modules/task/service.ts', start: 1, end: 1, hits: 1 }]);
    const reviews = reviewsFor(changed.head, changed.base);
    await withMockReviews(reviews, async (apiUrl, requests) => {
      const result = await runPolicyAsync(
        workspace,
        policyEnv(changed.base, changed.head, {
          PR_NUMBER: '1',
          GITHUB_REPOSITORY: 'guardrail/probe',
          GITHUB_TOKEN: 'guardrail-token',
          GITHUB_API_URL: apiUrl,
          ...extraEnv(changed.head),
        }),
      );
      if (expectedSuccess) {
        expectSuccess(result, `${id} policy`);
        expectOutput(
          result,
          [
            `Test-change presence check exempted by trusted maintainer approval on PR head ${changed.head}.`,
            'PR quality policy passed.',
          ],
          `${id} policy`,
        );
      } else {
        expectFailure(
          result,
          [
            'Exemption requires an APPROVED GitHub review by a trusted maintainer',
            'bound to PR head',
          ],
          `${id} policy`,
        );
        expectNoOutput(result, ['Test-change presence check exempted'], `${id} policy`);
      }
      if (requests.length === 0) {
        throw new Error(`${id}: expected a GitHub reviews API request.`);
      }
    });
  });
}

const probeGovernanceLabelNotAuthorization: Probe = {
  id: 'governance-label-not-authorization',
  category: 'governance',
  async run() {
    await approvalPolicyProbe(
      'governance-label-not-authorization',
      () => [],
      false,
      () => ({ PR_LABELS: 'tests-not-needed' }),
    );
  },
};

const probeGovernanceUntrustedReviewer: Probe = {
  id: 'governance-untrusted-reviewer',
  category: 'governance',
  async run() {
    await approvalPolicyProbe(
      'governance-untrusted-reviewer',
      (head) => [review(1, 'not-the-trusted-maintainer', 'APPROVED', head, '2026-12-17T00:00:01Z')],
      false,
    );
  },
};

const probeGovernanceStaleApproval: Probe = {
  id: 'governance-stale-approval',
  category: 'governance',
  async run() {
    await approvalPolicyProbe(
      'governance-stale-approval',
      (_head, base) => [review(1, 'hanfang5057-byte', 'APPROVED', base, '2026-12-17T00:00:01Z')],
      false,
    );
  },
};

const probeGovernanceRevokedApproval: Probe = {
  id: 'governance-revoked-approval',
  category: 'governance',
  async run() {
    await approvalPolicyProbe(
      'governance-revoked-approval',
      (head) => [
        review(1, 'hanfang5057-byte', 'APPROVED', head, '2026-12-17T00:00:01Z'),
        review(2, 'hanfang5057-byte', 'CHANGES_REQUESTED', head, '2026-12-17T00:00:02Z'),
      ],
      false,
    );
  },
};

const probeGovernanceTrustedApproval: Probe = {
  id: 'governance-trusted-head-approval',
  category: 'governance',
  async run() {
    await approvalPolicyProbe(
      'governance-trusted-head-approval',
      (head) => [review(1, 'hanfang5057-byte', 'APPROVED', head, '2026-12-17T00:00:01Z')],
      true,
    );
  },
};

const probeGovernanceMissingCoverageEvidence: Probe = {
  id: 'governance-missing-coverage-evidence',
  category: 'governance',
  async run() {
    await inWorkspace(
      'governance-missing-coverage-evidence',
      { nodeModules: false },
      (workspace) => {
        const initial = initPolicyWorkspace(workspace);
        const changed = addExecutableChange({
          workspace: initial.workspace,
          base: initial.base,
          head: initial.head,
        });
        writeFile(workspace, 'coverage/coverage-final.json', '{}\n');
        const result = runPolicy(workspace, policyEnv(changed.base));
        expectFailure(
          result,
          [
            'Missing coverage evidence for changed production file src/shared/result.ts',
            'not explicitly excluded from coverage',
          ],
          'missing coverage evidence policy',
        );
      },
    );
  },
};

const probeGovernanceExplicitExclusion: Probe = {
  id: 'governance-explicit-exclusion',
  category: 'governance',
  async run() {
    await inWorkspace('governance-explicit-exclusion', { nodeModules: false }, (workspace) => {
      const initial = initPolicyWorkspace(workspace);
      appendFile(workspace, 'src/main.ts', '\nexport const guardrailExcludedChange = 1;\n');
      addTestFileChange(workspace);
      const changed = commitPolicyChange(initial, 'guardrail change to excluded main.ts');
      writeFile(workspace, 'coverage/coverage-final.json', '{}\n');
      const result = runPolicy(workspace, policyEnv(changed.base));
      expectSuccess(result, 'explicitly excluded coverage policy');
      expectOutput(
        result,
        [
          'Changed-line coverage: no coverage-tracked executable changes.',
          'Explicitly excluded changes: src/main.ts.',
          'PR quality policy passed.',
        ],
        'explicitly excluded coverage policy',
      );
    });
  },
};

const probeGovernanceCommentOnlyCoverage: Probe = {
  id: 'governance-comment-only-coverage',
  category: 'governance',
  async run() {
    await inWorkspace('governance-comment-only-coverage', { nodeModules: false }, (workspace) => {
      const initial = initPolicyWorkspace(workspace);
      appendFile(
        workspace,
        'src/shared/result.ts',
        '\n// Guardrail comment-only production edit.\n',
      );
      addTestFileChange(workspace);
      const changed = commitPolicyChange(initial, 'guardrail comment-only coverage edit');
      writeCoverage(workspace, [{ file: 'src/shared/result.ts', start: 1, end: 1, hits: 1 }]);
      const result = runPolicy(workspace, policyEnv(changed.base));
      expectSuccess(result, 'comment-only coverage policy');
      expectOutput(
        result,
        [
          'Changed-line coverage: no executable changed lines in 1 coverage-tracked file(s).',
          'PR quality policy passed.',
        ],
        'comment-only coverage policy',
      );
      expectNoOutput(result, ['100.0%', '0/0'], 'comment-only coverage policy');
    });
  },
};

const probeGovernanceUncoveredChangedLine: Probe = {
  id: 'governance-uncovered-changed-line',
  category: 'governance',
  async run() {
    await inWorkspace('governance-uncovered-changed-line', { nodeModules: false }, (workspace) => {
      const initial = initPolicyWorkspace(workspace);
      const resultPath = path.join(workspace, 'src/shared/result.ts');
      appendFile(
        workspace,
        'src/shared/result.ts',
        '\nexport function guardrailUncovered(): number {\n  return 1;\n}\n',
      );
      addTestFileChange(workspace);
      const changed = commitPolicyChange(initial, 'guardrail uncovered production line');
      const lines = readFileSync(resultPath, 'utf8').split('\n');
      const start = lines.findIndex((line) => line.includes('guardrailUncovered')) + 1;
      if (start <= 0) {
        throw new Error('Could not locate the guardrail uncovered function line.');
      }
      writeCoverage(workspace, [{ file: 'src/shared/result.ts', start, end: start + 2, hits: 0 }]);
      const policy = runPolicy(workspace, policyEnv(changed.base));
      expectFailure(
        policy,
        ['Changed-line executable coverage is below 90%', '0/3 (0.0%; required 90%)'],
        'uncovered changed-line policy',
      );
    });
  },
};

const probes: readonly Probe[] = [
  probeTypeIllegalAssignment,
  probeTypeExplicitAny,
  probeTypeNonNullAssertion,
  probeTypeUnsafeAssertion,
  probeDomainUnvalidatedBrand,
  probeDomainReadonlyMutation,
  probeDomainNegativeTypeControls,
  probeDomainRuntimeFreeze,
  probeStateMissingBranch,
  probeStateIllegalTransition,
  probeAsyncFloatingPromise,
  probeAsyncVoidPromise,
  probeCodingIgnoreDirectives,
  probeCodingAllowedTypeNegative,
  probeArchitectureCycle,
  probeArchitectureCrossModule,
  probeSideEffectImports,
  probeSideEffectGlobals,
  probeSideEffectRandom,
  probeSideEffectDynamic,
  probeSideEffectLegalControl,
  probeStorageIsolation,
  probeGateFailingTest,
  probeGateInvalidType,
  probeGateIllegalArchitecture,
  probeGovernanceLabelNotAuthorization,
  probeGovernanceUntrustedReviewer,
  probeGovernanceStaleApproval,
  probeGovernanceRevokedApproval,
  probeGovernanceTrustedApproval,
  probeGovernanceMissingCoverageEvidence,
  probeGovernanceExplicitExclusion,
  probeGovernanceCommentOnlyCoverage,
  probeGovernanceUncoveredChangedLine,
];

function parseSelection(args: readonly string[]): readonly Probe[] {
  if (args.length === 0) {
    return probes;
  }
  if (args.length === 2 && args[0] === '--probe') {
    const selected = probes.find((probe) => probe.id === args[1]);
    if (selected === undefined) {
      throw new Error(`Unknown guardrail probe "${args[1] ?? ''}". Use --list to inspect IDs.`);
    }
    return [selected];
  }
  throw new Error('Usage: node scripts/guardrails.ts [--list | --probe <probe-id>]');
}

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--list') {
    for (const probe of probes) {
      process.stdout.write(`${probe.id}\t${probe.category}\n`);
    }
    return 0;
  }
  const selected = parseSelection(args);
  const failures: string[] = [];
  for (const probe of selected) {
    const startedAt = performance.now();
    try {
      await probe.run();
      const elapsed = Math.round(performance.now() - startedAt);
      process.stdout.write(`PASS ${probe.id} [${probe.category}] ${elapsed}ms\n`);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(probe.id);
      process.stderr.write(`FAIL ${probe.id} [${probe.category}]\n${message}\n`);
    }
  }
  if (failures.length > 0) {
    process.stderr.write(
      `Guardrails verification FAILED: ${failures.length}/${selected.length} probes failed (${failures.join(', ')}).\n`,
    );
    return 1;
  }
  process.stdout.write(
    `Guardrails verification passed: ${selected.length}/${probes.length} probes. Local rules verified; independent governance enforcement remains BLOCKED pending a separate trusted maintainer identity and branch protection (see docs/remediation-traceability.md).\n`,
  );
  return 0;
}

try {
  process.exitCode = await main();
} catch (error: unknown) {
  process.stderr.write(
    `Guardrails verification failed to start: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
}
