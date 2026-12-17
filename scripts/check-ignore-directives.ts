import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_ROOTS = ['src', 'scripts', 'type-tests', 'guardrails'];
const ROOT_FILES = ['vite.config.ts', '.dependency-cruiser.cjs'];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);
const TYPE_TEST_PREFIX = 'type-tests/';

const DIRECTIVES = {
  oxlint: ['oxlint', 'disable'].join('-'),
  eslint: ['eslint', 'disable'].join('-'),
  tsIgnore: ['@ts', 'ignore'].join('-'),
  tsNoCheck: ['@ts', 'nocheck'].join('-'),
  tsExpectError: ['@ts', 'expect-error'].join('-'),
} as const;
const FORBIDDEN_DIRECTIVES = Object.values(DIRECTIVES);

interface Violation {
  readonly file: string;
  readonly line: number;
  readonly directive: string;
}

function collectSourceFiles(): string[] {
  const files: string[] = [];

  function visit(relativeDirectory: string): void {
    const directory = path.join(ROOT, relativeDirectory);
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch (error: unknown) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return;
      }
      throw error;
    }
    for (const entry of entries) {
      const relativePath = path.join(relativeDirectory, entry.name);
      if (entry.isDirectory()) {
        visit(relativePath);
      } else if (entry.isFile() && SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
        files.push(relativePath.split(path.sep).join('/'));
      }
    }
  }

  for (const root of SOURCE_ROOTS) {
    visit(root);
  }
  for (const file of ROOT_FILES) {
    files.push(file);
  }
  return files.toSorted();
}

function isPermittedTypeNegativeDirective(relativeFile: string, line: string): boolean {
  if (!relativeFile.startsWith(TYPE_TEST_PREFIX) || !/\.tsx?$/.test(relativeFile)) {
    return false;
  }
  const marker = DIRECTIVES.tsExpectError;
  const index = line.indexOf(marker);
  if (index < 0) {
    return false;
  }
  const commentStart = line.slice(0, index).trimStart();
  const isComment =
    commentStart.startsWith('//') || commentStart.startsWith('/*') || commentStart.startsWith('*');
  const explanation = line.slice(index + marker.length).trimStart();
  return isComment && explanation.startsWith(':') && explanation.slice(1).trim().length >= 10;
}

function scanFile(relativeFile: string): Violation[] {
  const lines = readFileSync(path.join(ROOT, relativeFile), 'utf8').split(/\r?\n/);
  const violations: Violation[] = [];
  for (const [index, line] of lines.entries()) {
    for (const directive of FORBIDDEN_DIRECTIVES) {
      if (!line.includes(directive)) {
        continue;
      }
      if (
        directive === DIRECTIVES.tsExpectError &&
        isPermittedTypeNegativeDirective(relativeFile, line)
      ) {
        continue;
      }
      violations.push({ file: relativeFile, line: index + 1, directive });
    }
  }
  return violations;
}

const files = collectSourceFiles();
const violations = files.flatMap(scanFile);
if (violations.length > 0) {
  for (const violation of violations) {
    process.stderr.write(
      `${violation.file}:${violation.line}: forbidden ignore directive "${violation.directive}"\n`,
    );
  }
  process.stderr.write(
    `Ignore-directive check failed with ${violations.length} violation(s). Only type-tests/**/*.ts may use ${DIRECTIVES.tsExpectError} with a clear explanation.\n`,
  );
  process.exitCode = 1;
} else {
  process.stdout.write(
    `Ignore-directive check passed: scanned ${files.length} files; no unapproved suppression directives.\n`,
  );
}
