import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_ROOTS = ['src', 'scripts', 'type-tests'];
const ROOT_FILES = ['vite.config.ts', '.dependency-cruiser.mjs'];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);
const TYPE_TEST_PREFIX = 'type-tests/';
const TS_DIRECTIVE = /^(@ts-(?:ignore|nocheck|expect-error))\b/;
const LINT_DIRECTIVE = /^((?:oxlint|eslint)-disable(?:-next-line|-line|-file)?)\b/;

interface Violation {
  readonly file: string;
  readonly line: number;
  readonly directive: string;
}

function collectSourceFiles(): string[] {
  const files: string[] = [];
  function visit(relativeDirectory: string): void {
    let entries;
    try {
      entries = readdirSync(path.join(ROOT, relativeDirectory), { withFileTypes: true });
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
  files.push(...ROOT_FILES);
  return files.toSorted();
}

function scriptKindFor(file: string): ts.ScriptKind {
  if (file.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (file.endsWith('.jsx')) return ts.ScriptKind.JSX;
  if (/\.(?:js|mjs|cjs)$/.test(file)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function allowedTypeNegative(relativeFile: string, content: string, token: string): boolean {
  if (!relativeFile.startsWith(TYPE_TEST_PREFIX) || !/\.tsx?$/.test(relativeFile)) {
    return false;
  }
  if (token !== '@ts-expect-error') {
    return false;
  }
  const remainder = content.slice(token.length).trimStart();
  return remainder.startsWith(':') && remainder.slice(1).trim().length >= 10;
}

function inspectComments(relativeFile: string, text: string): Violation[] {
  const sourceFile = ts.createSourceFile(
    relativeFile,
    text,
    ts.ScriptTarget.Latest,
    true,
    scriptKindFor(relativeFile),
  );
  const comments = new Map<number, ts.CommentRange>();
  function collect(ranges: readonly ts.CommentRange[] | undefined): void {
    if (ranges === undefined) return;
    for (const range of ranges) {
      comments.set(range.pos, range);
    }
  }

  collect(ts.getLeadingCommentRanges(text, 0));
  function visit(node: ts.Node): void {
    collect(ts.getLeadingCommentRanges(text, node.getFullStart()));
    collect(ts.getTrailingCommentRanges(text, node.getEnd()));
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  collect(ts.getLeadingCommentRanges(text, sourceFile.endOfFileToken.getFullStart()));

  const violations: Violation[] = [];
  const orderedComments = [...comments.values()].toSorted((left, right) => left.pos - right.pos);
  for (const range of orderedComments) {
    const raw = text.slice(range.pos, range.end);
    const isBlock = raw.startsWith('/*');
    const body = isBlock ? raw.slice(2, -2) : raw.slice(raw.startsWith('///') ? 3 : 2);
    const baseLine = text.slice(0, range.pos).split(/\r?\n/).length;

    for (const [offset, rawLine] of body.split(/\r?\n/).entries()) {
      let content = rawLine.trimStart();
      if (isBlock && content.startsWith('*')) {
        content = content.replace(/^\*+\s?/, '').trimStart();
      }
      if (content.length === 0) continue;

      const tsMatch = TS_DIRECTIVE.exec(content);
      if (tsMatch !== null) {
        const token = tsMatch[1];
        if (token !== undefined && !allowedTypeNegative(relativeFile, content, token)) {
          violations.push({ file: relativeFile, line: baseLine + offset, directive: token });
        }
        continue;
      }
      const lintMatch = LINT_DIRECTIVE.exec(content);
      if (lintMatch !== null) {
        violations.push({
          file: relativeFile,
          line: baseLine + offset,
          directive: lintMatch[1] ?? content,
        });
      }
    }
  }
  return violations;
}

const files = collectSourceFiles();
for (const file of files) {
  if (
    /\.(test|spec)\.[^.]+$/.test(file) &&
    !(file.startsWith('src/') && file.endsWith('.test.ts'))
  ) {
    process.stderr.write(`${file}: test file excluded from discovery; use src/**/*.test.ts\n`);
    process.exitCode = 1;
  }
}

const violations = files.flatMap((file) =>
  inspectComments(file, readFileSync(path.join(ROOT, file), 'utf8')),
);

if (violations.length > 0) {
  for (const violation of violations) {
    process.stderr.write(
      `${violation.file}:${violation.line}: forbidden ignore directive "${violation.directive}"\n`,
    );
  }
  process.stderr.write(
    `Ignore-directive check failed with ${violations.length} violation(s). Only type-tests/**/*.ts may use @ts-expect-error with a clear explanation.\n`,
  );
  process.exitCode = 1;
} else {
  process.stdout.write(
    `Ignore-directive check passed: scanned ${files.length} files; only real comments are inspected, with no unapproved directives.\n`,
  );
}
