import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MIN_CHANGED_LINE_COVERAGE, isExplicitlyExcludedFromCoverage } from './coverage-policy.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COVERAGE_FILE = path.join(ROOT, 'coverage/coverage-final.json');
const TRUSTED_MAINTAINERS = ['hanfang5057-byte'] as const;
const GITHUB_API_VERSION = '2022-11-28';

interface LineCoverage {
  readonly executable: Set<number>;
  readonly covered: Set<number>;
}

interface ReviewRecord {
  readonly id: number;
  readonly login: string;
  readonly state: string;
  readonly commitId: string;
  readonly submittedAt: string;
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

function parseReview(value: unknown): ReviewRecord | undefined {
  if (
    !isRecord(value) ||
    typeof value.id !== 'number' ||
    !isRecord(value.user) ||
    typeof value.user.login !== 'string' ||
    typeof value.state !== 'string' ||
    typeof value.commit_id !== 'string' ||
    typeof value.submitted_at !== 'string'
  ) {
    return undefined;
  }
  return {
    id: value.id,
    login: value.user.login,
    state: value.state,
    commitId: value.commit_id,
    submittedAt: value.submitted_at,
  };
}

async function fetchPullRequestReviews(): Promise<readonly ReviewRecord[]> {
  const token = process.env.GITHUB_TOKEN?.trim() ?? '';
  const repository = process.env.GITHUB_REPOSITORY?.trim() ?? '';
  const prNumber = process.env.PR_NUMBER?.trim() ?? '';
  if (token.length === 0 || repository.length === 0 || !/^\d+$/.test(prNumber)) {
    throw new Error(
      'A trusted test-change exemption requires GITHUB_TOKEN, GITHUB_REPOSITORY and PR_NUMBER for GitHub review verification.',
    );
  }
  const apiUrl = (process.env.GITHUB_API_URL?.trim() || 'https://api.github.com').replace(
    /\/$/,
    '',
  );
  const response = await fetch(
    `${apiUrl}/repos/${repository}/pulls/${prNumber}/reviews?per_page=100`,
    {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': GITHUB_API_VERSION,
      },
    },
  );
  if (!response.ok) {
    throw new Error(`GitHub review lookup failed with HTTP ${response.status}.`);
  }
  const raw: unknown = await response.json();
  if (!Array.isArray(raw)) {
    throw new Error('GitHub review lookup did not return an array.');
  }
  return raw.map(parseReview).filter((review): review is ReviewRecord => review !== undefined);
}

function hasTrustedApprovalOnHead(reviews: readonly ReviewRecord[], headSha: string): boolean {
  const latestByUser = new Map<string, ReviewRecord>();
  const ordered = reviews.toSorted(
    (left, right) => left.submittedAt.localeCompare(right.submittedAt) || left.id - right.id,
  );
  for (const review of ordered) {
    const login = review.login.toLowerCase();
    if (
      !TRUSTED_MAINTAINERS.some((maintainer) => maintainer.toLowerCase() === login) ||
      review.state === 'COMMENTED' ||
      review.state === 'PENDING'
    ) {
      continue;
    }
    latestByUser.set(login, review);
  }
  return [...latestByUser.values()].some(
    (review) => review.state === 'APPROVED' && review.commitId === headSha,
  );
}

async function checkTestPresence(
  productionFiles: readonly string[],
  testFiles: readonly string[],
): Promise<readonly string[]> {
  if (productionFiles.length === 0 || testFiles.length > 0) {
    return [];
  }

  const headSha = process.env.PR_HEAD_SHA?.trim() ?? '';
  if (!/^[a-f0-9]{40}$/.test(headSha)) {
    return [
      'Test-change exemption requires PR_HEAD_SHA to be the 40-character current PR head commit.',
    ];
  }

  let reviewedOnHead: boolean;
  try {
    reviewedOnHead = hasTrustedApprovalOnHead(await fetchPullRequestReviews(), headSha);
  } catch (error: unknown) {
    return [
      `Test-change exemption could not be verified: ${
        error instanceof Error ? error.message : String(error)
      }`,
    ];
  }
  if (!reviewedOnHead) {
    return [
      `Production files changed without any added or modified test file (${productionFiles.join(
        ', ',
      )}).`,
      `Exemption requires an APPROVED GitHub review by a trusted maintainer (${TRUSTED_MAINTAINERS.join(
        ', ',
      )}) bound to PR head ${headSha}. Labels, comments and PR descriptions are not accepted.`,
    ];
  }

  writeOut(
    `Test-change presence check exempted by trusted maintainer approval on PR head ${headSha}. Coverage and changed-line gates still apply.`,
  );
  return [];
}

async function main(): Promise<number> {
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

  const files = changedFiles(mergeBase);
  const productionFiles = files.filter(isProductionSource);
  const testFiles = files.filter(isTestFile);
  const failures = [...(await checkTestPresence(productionFiles, testFiles))];

  const coverage = loadCoverage();
  let executableCount = 0;
  let coveredCount = 0;
  let verifiedFileCount = 0;
  const uncovered: string[] = [];
  const excludedFiles: string[] = [];

  for (const [file, lines] of addedLinesByFile(mergeBase)) {
    if (!productionFiles.includes(file)) {
      continue;
    }
    if (isExplicitlyExcludedFromCoverage(file)) {
      excludedFiles.push(file);
      continue;
    }
    const fileCoverage = coverage.get(file);
    if (fileCoverage === undefined) {
      failures.push(
        `Missing coverage evidence for changed production file ${file}; it is not explicitly excluded from coverage.`,
      );
      continue;
    }
    verifiedFileCount += 1;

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

  if (executableCount === 0) {
    const excludedNote =
      excludedFiles.length > 0 ? ` Explicitly excluded changes: ${excludedFiles.join(', ')}.` : '';
    writeOut(
      verifiedFileCount > 0
        ? `Changed-line coverage: no executable changed lines in ${verifiedFileCount} coverage-tracked file(s).${excludedNote}`
        : `Changed-line coverage: no coverage-tracked executable changes.${excludedNote}`,
    );
  } else {
    const percentage = (coveredCount / executableCount) * 100;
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
  process.exitCode = await main();
} catch (error: unknown) {
  writeError(`PR quality policy failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
