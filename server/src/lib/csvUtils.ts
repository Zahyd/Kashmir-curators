/**
 * Escapes CSV formula-injection characters and wraps cells safely per RFC 4180.
 */
const FORMULA_TRIGGERS = new Set(['=', '+', '-', '@', '\t', '\r']);

function startsWithFormulaPrefix(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (FORMULA_TRIGGERS.has(ch)) {
      return true;
    }
    if (value.charCodeAt(i) > 32) {
      return false;
    }
  }
  return false;
}

export function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const neutralized = startsWithFormulaPrefix(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function buildCsvRow(cells: unknown[]): string {
  return cells.map((cell) => sanitizeCsvCell(cell)).join(',');
}
