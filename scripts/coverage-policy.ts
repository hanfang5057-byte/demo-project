export const COVERAGE_INCLUDE = ['src/**/*.ts'] as const;

export const COVERAGE_EXCLUDES = [
  'src/**/*.test.ts',
  'src/main.ts',
  'src/modules/*/index.ts',
] as const;

export const MIN_CHANGED_LINE_COVERAGE = 90;

function globToRegExp(glob: string): RegExp {
  const pattern = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replaceAll('**/', '(?:.*/)?')
    .replaceAll('**', '.*')
    .replaceAll('*', '[^/]*');
  return new RegExp(`^${pattern}$`);
}

const EXCLUDE_PATTERNS = COVERAGE_EXCLUDES.map(globToRegExp);

export function isExplicitlyExcludedFromCoverage(relativeFile: string): boolean {
  return EXCLUDE_PATTERNS.some((pattern) => pattern.test(relativeFile));
}
