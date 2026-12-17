import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COVERAGE_FILE = path.join(ROOT, 'coverage/coverage-final.json');
const MIN_CHANGED_LINE_COVERAGE = 90;
const TEST_EXEMPTION_LABEL = 'tests-not-needed';

interface LineCoverage {
  readonly executable: Set<number>;
  readonly covered: Set<number>;
}

function writeOut(message: string): void {
  process.stdout.write(`${message}\n`);
}

function writeError(message: string): void {
  process.stderr.write(`${message}\n`);
}

function git(args: readonly string[]): string {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trimEnd();
}

function isTestFile(file: string): boolean {
  return (
    /(?:^|\/)(?:tests?|__tests__)\//.test(file) || /\.(?:test|spec)\.(?:[cm]?[jt]sx?)$/.test(file)
  );
}

function isProductionSource(file: string): boolean {
  return file.startsWith('src/') && /\.(?:ts|tsx)$/.test(file) && !isTestFile(file);
}

function changedFiles(base: string): readonly string[] {
  const output = git([
    '-c',
    'core.quotepath=false',
    'diff',
    '--name-only',
    '--diff-filter=ACMRT',
    `${base}...HEAD`,
  ]);
  return output
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function parseAddedLines(diff: string): Map<string, Set<number>> {
  const result = new Map<string, Set<number>>();
  let currentFile: string | null = null;

  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ b/')) {
      const [file] = line.slice('+++ b/'.length).split('\t');
      currentFile = file !== undefined && file.length > 0 ? file : null;
      continue;
    }
    if (line.startsWith('+++ /dev/null')) {
      currentFile = null;
      continue;
    }
    if (currentFile === null || !line.startsWith('@@ ')) {
      continue;
    }

    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk === null) {
      continue;
    }
    const startText = hunk[1];
    if (startText === undefined) {
      continue;
    }
    const start = Number(startText);
    const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
    if (!Number.isInteger(start) || !Number.isInteger(count) || count <= 0) {
      continue;
    }

    let lines = result.get(currentFile);
    if (lines === undefined) {
      lines = new Set<number>();
      result.set(currentFile, lines);
    }
    for (let lineNumber = start; lineNumber < start + count; lineNumber += 1) {
      lines.add(lineNumber);
    }
  }

  return result;
}

function addedLinesByFile(base: string): Map<string, Set<number>> {
  const diff = git([
    '-c',
    'core.quotepath=false',
    'diff',
    '--unified=0',
    '--no-color',
    '--no-ext-diff',
    '--diff-filter=ACMRT',
    base,
    'HEAD',
    '--',
    'src',
  ]);
  return parseAddedLines(diff);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function lineRange(value: unknown): { readonly start: number; readonly end: number } | undefined {
  if (!isRecord(value) || !isRecord(value.start) || !isRecord(value.end)) {
    return undefined;
  }
  const start = value.start.line;
  const end = value.end.line;
  if (typeof start !== 'number' || typeof end !== 'number') {
    return undefined;
  }
  return { start, end };
}

function loadCoverage(): Map<string, LineCoverage> {
  const raw: unknown = JSON.parse(readFileSync(COVERAGE_FILE, 'utf8'));
  if (!isRecord(raw)) {
    throw new Error('coverage/coverage-final.json must contain an object.');
  }

  const result = new Map<string, LineCoverage>();
  for (const [key, entry] of Object.entries(raw)) {
    if (!isRecord(entry) || !isRecord(entry.statementMap) || !isRecord(entry.s)) {
      continue;
    }
    const declaredPath = entry.path;
    const absolutePath = typeof declaredPath === 'string' ? declaredPath : key;
    const relativePath = path
      .relative(ROOT, path.resolve(ROOT, absolutePath))
      .split(path.sep)
      .join('/');
    const summary =
      result.get(relativePath) ??
      ({
        executable: new Set<number>(),
        covered: new Set<number>(),
      } satisfies LineCoverage);

    for (const [statementId, location] of Object.entries(entry.statementMap)) {
      const range = lineRange(location);
      const hits = entry.s[statementId];
      if (range === undefined || typeof hits !== 'number') {
        continue;
      }
      for (let line = range.start; line <= range.end; line += 1) {
        summary.executable.add(line);
        if (hits > 0) {
          summary.covered.add(line);
        }
      }
    }
    result.set(relativePath, summary);
  }
  return result;
}

function checkTestPresence(files: readonly string[], labels: readonly string[]): readonly string[] {
  const productionFiles = files.filter(isProductionSource);
  const testFiles = files.filter(isTestFile);
  if (productionFiles.length === 0 || testFiles.length > 0) {
    return [];
  }
  if (labels.includes(TEST_EXEMPTION_LABEL)) {
    writeOut(
      `Test-change requirement explicitly exempted by the "${TEST_EXEMPTION_LABEL}" label. Coverage and mutation gates still apply.`,
    );
    return [];
  }
  return [
    `Production files changed without any added or modified test file (${productionFiles.join(
      ', ',
    )}).`,
    `Add or update tests, or explicitly justify an exemption with the "${TEST_EXEMPTION_LABEL}" label.`,
  ];
}

function main(): number {
  const baseRef = process.env.DIFF_BASE?.trim() ?? '';
  if (baseRef.length === 0) {
    writeOut('PR quality policy skipped: DIFF_BASE is not set.');
    return 0;
  }

  const mergeBase = git(['merge-base', baseRef, 'HEAD']).split('\n')[0]?.trim();
  if (mergeBase === undefined || mergeBase.length === 0) {
    writeError(`PR quality policy failed: could not resolve a merge base for ${baseRef}.`);
    return 1;
  }

  const labels = (process.env.PR_LABELS ?? '')
    .split(',')
    .map((label) => label.trim())
    .filter((label) => label.length > 0);
  const failures = [...checkTestPresence(changedFiles(mergeBase), labels)];

  const changedLines = addedLinesByFile(mergeBase);
  const coverage = loadCoverage();
  let executableCount = 0;
  let coveredCount = 0;
  const uncovered: string[] = [];

  for (const [file, lines] of changedLines) {
    const fileCoverage = coverage.get(file);
    if (fileCoverage === undefined) {
      continue;
    }
    for (const line of Array.from(lines).toSorted((left, right) => left - right)) {
      if (!fileCoverage.executable.has(line)) {
        continue;
      }
      executableCount += 1;
      if (fileCoverage.covered.has(line)) {
        coveredCount += 1;
      } else {
        uncovered.push(`${file}:${line}`);
      }
    }
  }

  const percentage = executableCount === 0 ? 100 : (coveredCount / executableCount) * 100;
  writeOut(
    `Changed-line executable coverage: ${coveredCount}/${executableCount} (${percentage.toFixed(
      1,
    )}%; required ${MIN_CHANGED_LINE_COVERAGE}%).`,
  );
  if (percentage < MIN_CHANGED_LINE_COVERAGE) {
    failures.push(
      `Changed-line executable coverage is below ${MIN_CHANGED_LINE_COVERAGE}%${
        uncovered.length > 0 ? `: ${uncovered.join(', ')}` : '.'
      }`,
    );
  }

  if (failures.length > 0) {
    for (const failure of failures) {
      writeError(`PR quality policy: ${failure}`);
    }
    return 1;
  }

  writeOut('PR quality policy passed.');
  return 0;
}

try {
  process.exitCode = main();
} catch (error: unknown) {
  writeError(`PR quality policy failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
