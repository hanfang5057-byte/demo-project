import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUSINESS_ROOTS = ['src/modules', 'src/shared'];
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts']);

interface Violation {
  readonly file: string;
  readonly line: number;
  readonly message: string;
}

function collectFiles(): string[] {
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
      } else if (
        entry.isFile() &&
        SOURCE_EXTENSIONS.has(path.extname(entry.name)) &&
        !/\.(?:test|spec)\.tsx?$/.test(entry.name)
      ) {
        files.push(relativePath.split(path.sep).join('/'));
      }
    }
  }

  for (const root of BUSINESS_ROOTS) {
    visit(root);
  }
  return files.toSorted();
}

function inspectFile(relativeFile: string): Violation[] {
  const text = readFileSync(path.join(ROOT, relativeFile), 'utf8');
  const sourceFile = ts.createSourceFile(
    relativeFile,
    text,
    ts.ScriptTarget.Latest,
    true,
    relativeFile.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const violations: Violation[] = [];

  function report(node: ts.Node, message: string): void {
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    violations.push({ file: relativeFile, line: line + 1, message });
  }

  function walk(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        report(node, 'dynamic import() is not allowed in business code; inject the capability.');
      } else if (ts.isIdentifier(node.expression)) {
        if (node.expression.text === 'require') {
          report(node, 'require() is not allowed in business code; use an injected port.');
        } else if (node.expression.text === 'eval') {
          report(node, 'eval() is not allowed in business code.');
        }
      }
    }

    if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) {
      if (node.expression.text === 'Function') {
        report(node, 'Function constructor is not allowed in business code.');
      }
    }

    if (ts.isIdentifier(node) && node.text === 'random') {
      report(
        node,
        'randomness sources must be injected; Math.random and its aliases are forbidden.',
      );
    }

    ts.forEachChild(node, walk);
  }

  walk(sourceFile);
  return violations;
}

const files = collectFiles();
const violations = files.flatMap(inspectFile);
if (violations.length > 0) {
  for (const violation of violations) {
    process.stderr.write(`${violation.file}:${violation.line}: ${violation.message}\n`);
  }
  process.stderr.write(`Business boundary check failed with ${violations.length} violation(s).\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(
    `Business boundary check passed: scanned ${files.length} files for dynamic loading and randomness.\n`,
  );
}
