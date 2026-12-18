import { spawnSync } from 'node:child_process';
import {
  cpSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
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
  '.dependency-cruiser.mjs',
  'stryker.config.json',
  '.gitignore',
  '.node-version',
  'pnpm-workspace.yaml',
];
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

type Tool = 'tsc' | 'lint' | 'arch' | 'directives' | 'test' | 'verify' | 'fmt';

interface Step {
  readonly tool: Tool;
  readonly args: readonly string[];
  readonly expect: 'pass' | 'fail';
  readonly includes: readonly string[];
}

interface Probe {
  readonly id: string;
  readonly category: string;
  readonly files?: Readonly<Record<string, string>>;
  readonly steps: readonly Step[];
}

function ok(tool: Tool, args: readonly string[] = [], includes: readonly string[] = []): Step {
  return { tool, args, expect: 'pass', includes };
}

function bad(tool: Tool, args: readonly string[], includes: readonly string[]): Step {
  return { tool, args, expect: 'fail', includes };
}

const crossModuleFiles = {
  'src/modules/guardrail-other/internal.ts': 'export const guardrailInternal = 1;\n',
  'src/modules/guardrail-other/index.ts': "export { guardrailInternal } from './internal.js';\n",
  'src/modules/guardrail/guardrail-cross-probe.ts':
    "import { guardrailInternal } from '../guardrail-other/internal.js';\n\nexport const guardrailCross = guardrailInternal + 1;\n",
};

const probes: readonly Probe[] = [
  {
    id: 'type-illegal-assignment',
    category: 'type',
    files: {
      'src/guardrail-type-probe.ts':
        "export const guardrailInvalidType: number = 'not a number';\n",
    },
    steps: [bad('tsc', [], ['TS2322', 'not assignable'])],
  },
  {
    id: 'type-explicit-any',
    category: 'type',
    files: { 'src/guardrail-any-probe.ts': 'export const guardrailAny: any = 1;\n' },
    steps: [bad('lint', ['src/guardrail-any-probe.ts'], ['typescript(no-explicit-any)'])],
  },
  {
    id: 'type-non-null-assertion',
    category: 'type',
    files: {
      'src/guardrail-non-null-probe.ts':
        'export function guardrailLength(value?: string): number {\n  return value!.length;\n}\n',
    },
    steps: [
      bad('lint', ['src/guardrail-non-null-probe.ts'], ['typescript(no-non-null-assertion)']),
    ],
  },
  {
    id: 'type-unsafe-assertion',
    category: 'type',
    files: {
      'src/guardrail-assertion-probe.ts':
        'export function guardrailAssertion(value: unknown): string {\n  return value as string;\n}\n',
    },
    steps: [
      bad('lint', ['src/guardrail-assertion-probe.ts'], ['typescript(no-unsafe-type-assertion)']),
    ],
  },
  {
    id: 'domain-unvalidated-brand',
    category: 'domain',
    files: {
      'src/modules/guardrail/guardrail-brand-probe.ts':
        "import { z } from 'zod';\nconst id = z.string().brand<'ProbeId'>();\ntype ProbeId = z.output<typeof id>;\n\nexport const guardrailUnvalidatedId: ProbeId = 'unvalidated-id';\n",
    },
    steps: [bad('tsc', [], ['TS2322', 'ProbeId'])],
  },
  {
    id: 'domain-readonly-mutation',
    category: 'domain',
    files: {
      'src/modules/guardrail/guardrail-readonly-probe.ts':
        "export function guardrailMutate(item: { readonly title: string }): void {\n  item.title = 'mutated';\n}\n",
    },
    steps: [bad('tsc', [], ['TS2540', 'read-only property'])],
  },
  {
    id: 'domain-negative-type-controls',
    category: 'domain',
    steps: [ok('tsc'), ok('directives', [], ['Ignore-directive check passed'])],
  },
  {
    id: 'state-missing-branch',
    category: 'state',
    files: {
      'src/modules/guardrail/guardrail-state-probe.ts':
        "export function label(state: 'open' | 'closed'): string { switch (state) { case 'open': return 'open'; } }",
    },
    steps: [
      bad(
        'lint',
        ['src/modules/guardrail/guardrail-state-probe.ts'],
        ['switch-exhaustiveness-check'],
      ),
    ],
  },
  {
    id: 'test-discovery',
    category: 'gate',
    files: {
      'src/modules/guardrail/discovery.test.ts':
        "import { it, expect } from 'vite-plus/test'; it('runs a discovered test', () => { expect(1 + 1).toBe(2); });",
    },
    steps: [ok('test', ['src/modules/guardrail/discovery.test.ts'], ['1 passed'])],
  },
  {
    id: 'async-floating-promise',
    category: 'async',
    files: {
      'src/guardrail-floating-probe.ts': [
        'export async function guardrailWork(): Promise<void> {}',
        '',
        'export function guardrailCaller(): void {',
        '  guardrailWork();',
        '}',
        '',
      ].join('\n'),
    },
    steps: [bad('lint', ['src/guardrail-floating-probe.ts'], ['typescript(no-floating-promises)'])],
  },
  {
    id: 'async-void-promise',
    category: 'async',
    files: {
      'src/guardrail-void-probe.ts': [
        'export async function guardrailWork(): Promise<void> {}',
        '',
        'export function guardrailCaller(): void {',
        '  void guardrailWork();',
        '}',
        '',
      ].join('\n'),
    },
    steps: [bad('lint', ['src/guardrail-void-probe.ts'], ['typescript(no-floating-promises)'])],
  },
  {
    id: 'coding-ignore-directives',
    category: 'coding',
    files: {
      'src/shared/guardrail-ignore-probe.ts': [
        '// @ts-ignore',
        '// @ts-nocheck',
        '// @ts-expect-error',
        '// oxlint-disable',
        '// eslint-disable',
        'export const guardrailIgnored = 1;',
        '',
      ].join('\n'),
    },
    steps: [
      bad(
        'directives',
        [],
        [
          'failed with 5 violation(s)',
          'forbidden ignore directive "@ts-ignore"',
          'forbidden ignore directive "@ts-nocheck"',
          'forbidden ignore directive "@ts-expect-error"',
          'forbidden ignore directive "oxlint-disable"',
          'forbidden ignore directive "eslint-disable"',
        ],
      ),
      bad('lint', ['src/shared/guardrail-ignore-probe.ts'], ['typescript(ban-ts-comment)']),
    ],
  },
  {
    id: 'coding-ignore-string-control',
    category: 'coding',
    files: {
      'src/shared/guardrail-string-control.ts': [
        "export const guardrailSingle = '// @ts-ignore';",
        'export const guardrailDouble = "/* eslint-disable */";',
        'export const guardrailTemplate = `// @ts-nocheck\\n@ts-expect-error`;',
        '',
      ].join('\n'),
    },
    steps: [ok('directives', [], ['Ignore-directive check passed'])],
  },
  {
    id: 'architecture-cycle',
    category: 'architecture',
    files: {
      'src/shared/guardrail-cycle-a.ts':
        "import { guardrailB } from './guardrail-cycle-b.js';\n\nexport const guardrailA = guardrailB + 1;\n",
      'src/shared/guardrail-cycle-b.ts':
        "import { guardrailA } from './guardrail-cycle-a.js';\n\nexport const guardrailB = guardrailA + 1;\n",
    },
    steps: [bad('arch', [], ['no-circular'])],
  },
  {
    id: 'architecture-illegal-dependency',
    category: 'architecture',
    files: {
      'src/adapters/guardrail.ts': 'export const adapter = 1;',
      'src/modules/guardrail/guardrail-adapter-probe.ts':
        "export { adapter } from '../../adapters/guardrail.js';",
    },
    steps: [bad('arch', [], ['modules-cannot-import-adapters'])],
  },
  {
    id: 'architecture-cross-module',
    category: 'architecture',
    files: crossModuleFiles,
    steps: [bad('arch', [], ['cross-module-public-entry-only'])],
  },
  {
    id: 'architecture-undeclared-dependency',
    category: 'architecture',
    files: {
      'src/node_modules/guardrail-undeclared/package.json':
        '{"name":"guardrail-undeclared","version":"1.0.0","main":"index.js"}\n',
      'src/node_modules/guardrail-undeclared/index.js': 'module.exports = 1;\n',
      'src/shared/guardrail-undeclared-probe.ts':
        "import value from 'guardrail-undeclared';\n\nexport const guardrailUndeclared = value;\n",
    },
    steps: [bad('arch', [], ['no-undeclared-dependencies'])],
  },
  {
    id: 'architecture-production-imports-test',
    category: 'architecture',
    files: {
      'src/modules/guardrail/service.test.ts': 'export {};',
      'src/modules/guardrail/guardrail-test-import-probe.ts':
        "import './service.test.js';\n\nexport const guardrailTestImport = 1;\n",
    },
    steps: [bad('arch', [], ['production-cannot-import-tests'])],
  },
  {
    id: 'architecture-production-imports-dev',
    category: 'architecture',
    files: {
      'src/modules/guardrail/guardrail-dev-import-probe.ts':
        "import ts from 'typescript';\n\nexport const guardrailDevDependency = ts;\n",
    },
    steps: [bad('arch', [], ['production-cannot-import-dev-dependencies'])],
  },
  {
    id: 'side-effect-dns',
    category: 'side-effect',
    files: {
      'src/modules/guardrail/dns.ts': "export { lookup } from 'node:dns/promises';",
      'src/shared/guardrail-dns.ts': "export { lookup } from 'dns/promises';",
    },
    steps: [
      bad(
        'lint',
        ['src/modules/guardrail/dns.ts', 'src/shared/guardrail-dns.ts'],
        ['no-restricted-imports', "'node:dns/promises'", "'dns/promises'"],
      ),
      bad(
        'arch',
        [],
        ['business-cannot-import-side-effect-core', 'guardrail/dns.ts', 'guardrail-dns.ts'],
      ),
    ],
  },
  {
    id: 'side-effect-imports',
    category: 'side-effect',
    files: {
      'src/shared/guardrail-import-probe.ts': [
        "import fs from 'fs';",
        "import * as readFile from 'node:fs/promises';",
        "import http from 'http';",
        "import https from 'node:https';",
        '',
        'export const guardrailImports = { fs, readFile, http, https };',
        '',
      ].join('\n'),
    },
    steps: [
      bad(
        'lint',
        ['src/shared/guardrail-import-probe.ts'],
        ['no-restricted-imports', "'fs'", "'node:fs/promises'", "'http'", "'node:https'"],
      ),
      bad('arch', [], ['business-cannot-import-side-effect-core']),
    ],
  },
  {
    id: 'side-effect-globals',
    category: 'side-effect',
    files: {
      'src/shared/guardrail-globals-probe.ts': [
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
    },
    steps: [
      bad(
        'lint',
        ['src/shared/guardrail-globals-probe.ts'],
        [
          'no-restricted-globals',
          "Unexpected use of 'process'",
          "Unexpected use of 'Date'",
          "Unexpected use of 'fetch'",
          "Unexpected use of 'WebSocket'",
          "Unexpected use of 'performance'",
          "Unexpected use of 'crypto'",
        ],
      ),
    ],
  },
  {
    id: 'side-effect-random',
    category: 'side-effect',
    files: {
      'src/shared/guardrail-random-probe.ts': [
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
    },
    steps: [
      bad(
        'lint',
        ['src/shared/guardrail-random-probe.ts'],
        ['no-restricted-properties', 'Math.random'],
      ),
    ],
  },
  {
    id: 'side-effect-dynamic-code',
    category: 'side-effect',
    files: {
      'src/shared/guardrail-dynamic-probe.ts': [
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
    },
    steps: [
      bad(
        'lint',
        ['src/shared/guardrail-dynamic-probe.ts'],
        ['no-restricted-imports', 'no-restricted-globals', 'no-eval', 'no-new-func'],
      ),
    ],
  },
  {
    id: 'side-effect-legal-control',
    category: 'side-effect',
    files: {
      'src/adapters/guardrail-dns.ts': "export { lookup } from 'node:dns/promises';",
      'src/shared/guardrail-pure-control.ts': [
        'export function resolve(lookup: (host: string) => Promise<string>, host: string) { return lookup(host); }',
        'interface RandomSource {',
        '  random(): number;',
        '}',
        '',
        'export function guardrailCalculate(source: RandomSource): number {',
        '  return source.random() + Math.floor(Math.max(0, 1));',
        '}',
        '',
        "export const guardrailExampleText = '// @ts-ignore';",
        '',
      ].join('\n'),
    },
    steps: [
      ok('lint', ['src/shared/guardrail-pure-control.ts', 'src/adapters/guardrail-dns.ts']),
      ok('arch', [], ['no dependency violations found']),
      ok('directives', [], ['Ignore-directive check passed']),
    ],
  },
  {
    id: 'gate-untested-entry',
    category: 'gate',
    files: {
      'src/modules/guardrail/index.ts': 'export function uncovered() { return 1; }',
    },
    steps: [ok('fmt'), bad('verify', [], ['src/modules/guardrail/index.ts', 'per-file threshold'])],
  },
  {
    id: 'gate-undiscovered-test',
    category: 'gate',
    files: {
      'scripts/ignored.test.ts': 'export const ignored = true;',
      'src/ignored.test.mts':
        "import { it, expect } from 'vite-plus/test'; it('ignored', () => { expect(1).toBe(2); });",
    },
    steps: [
      ok('fmt'),
      bad(
        'verify',
        [],
        ['src/ignored.test.mts', 'scripts/ignored.test.ts', 'use src/**/*.test.ts'],
      ),
    ],
  },
  {
    id: 'gate-failing-test',
    category: 'gate',
    files: {
      'src/guardrail-gate-failing.test.ts': [
        "import { expect, it } from 'vite-plus/test';",
        '',
        "it('guardrail injected failing test', () => {",
        '  expect(1).toBe(2);',
        '});',
        '',
      ].join('\n'),
    },
    steps: [
      ok('fmt'),
      bad('verify', [], ['guardrail injected failing test', 'expected 1 to be 2']),
    ],
  },
  {
    id: 'gate-invalid-type',
    category: 'gate',
    files: {
      'src/guardrail-gate-type.ts': "export const guardrailGateInvalidType: number = 'invalid';\n",
    },
    steps: [ok('fmt'), bad('verify', [], ['TS2322'])],
  },
  {
    id: 'gate-illegal-architecture',
    category: 'gate',
    files: crossModuleFiles,
    steps: [ok('fmt'), bad('verify', [], ['cross-module-public-entry-only'])],
  },
];

function createWorkspace(id: string): string {
  const workspace = mkdtempSync(path.join(tmpdir(), `demo-project-guardrails-${id}-`));
  for (const directory of COPY_DIRECTORIES) {
    cpSync(path.join(ROOT, directory), path.join(workspace, directory), { recursive: true });
  }
  for (const file of COPY_FILES) {
    copyFileSync(path.join(ROOT, file), path.join(workspace, file));
  }
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(workspace, 'node_modules'), 'dir');
  return workspace;
}

function writeProbeFiles(workspace: string, files: Readonly<Record<string, string>>): void {
  for (const [relativeFile, content] of Object.entries(files)) {
    const target = path.join(workspace, relativeFile);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content, 'utf8');
  }
}

function commandFor(
  tool: Tool,
  workspace: string,
  args: readonly string[],
): readonly [string, readonly string[]] {
  switch (tool) {
    case 'tsc':
      return [TSC, ['--noEmit']];
    case 'lint':
      return [VP, ['lint', ...args]];
    case 'arch':
      return [DEPCRUISE, ['src', '--config', '.dependency-cruiser.mjs']];
    case 'directives':
      return [process.execPath, [path.join(workspace, 'scripts/check-ignore-directives.ts')]];
    case 'test':
      return [VP, ['test', ...args]];
    case 'verify':
      return [VP, ['run', 'verify']];
    case 'fmt':
      return [VP, ['fmt']];
  }
}

function runProbe(probe: Probe): void {
  const workspace = createWorkspace(probe.id);
  try {
    writeProbeFiles(workspace, probe.files ?? {});
    for (const step of probe.steps) {
      const [command, args] = commandFor(step.tool, workspace, step.args);
      const result = spawnSync(command, args, {
        cwd: workspace,
        encoding: 'utf8',
        maxBuffer: 32 * 1024 * 1024,
        timeout: 120_000,
      });
      const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.replace(ANSI, '').trim();
      const failed = result.status !== 0;
      if (step.expect === 'pass' ? failed : result.status === null || !failed) {
        throw new Error(
          `${probe.id} [${step.tool}] expected ${step.expect}, received exit ${String(result.status)}\n${output.slice(-7000)}`,
        );
      }
      for (const token of step.includes) {
        if (!output.includes(token)) {
          throw new Error(
            `${probe.id} [${step.tool}] missing diagnostic "${token}"\n${output.slice(-7000)}`,
          );
        }
      }
    }
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

function main(): number {
  const args = process.argv.slice(2);
  let selected: readonly Probe[] = probes;
  if (args.length === 1 && args[0] === '--list') {
    for (const probe of probes) {
      process.stdout.write(`${probe.id}\t${probe.category}\n`);
    }
    return 0;
  }
  if (args.length === 2 && args[0] === '--probe') {
    const found = probes.find((probe) => probe.id === args[1]);
    if (found === undefined) {
      process.stderr.write(
        `Unknown guardrail probe "${args[1] ?? ''}". Use --list to inspect IDs.\n`,
      );
      return 1;
    }
    selected = [found];
  } else if (args.length > 0) {
    process.stderr.write('Usage: node scripts/guardrails.ts [--list | --probe <id>]\n');
    return 1;
  }

  const failures: string[] = [];
  for (const probe of selected) {
    const started = performance.now();
    try {
      runProbe(probe);
      process.stdout.write(
        `PASS ${probe.id} [${probe.category}] ${Math.round(performance.now() - started)}ms\n`,
      );
    } catch (error: unknown) {
      failures.push(probe.id);
      process.stderr.write(
        `FAIL ${probe.id} [${probe.category}]\n${error instanceof Error ? error.message : String(error)}\n`,
      );
    }
  }
  if (failures.length > 0) {
    process.stderr.write(
      `Guardrails verification FAILED: ${failures.length}/${selected.length} failed (${failures.join(', ')}).\n`,
    );
    return 1;
  }
  process.stdout.write(
    `Guardrails verification passed: ${selected.length}/${probes.length} probes.\n`,
  );
  return 0;
}

process.exitCode = main();
