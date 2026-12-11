/**
 * RFC 4180 CSV serializer with formula-injection neutralization (OWASP CSV Injection mitigation).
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

export function buildCsvContent(headers: unknown[] | null, rows: unknown[][]): string {
  const lines: string[] = [];
  if (headers && headers.length > 0) {
    lines.push(buildCsvRow(headers));
  }
  for (const row of rows) {
    lines.push(buildCsvRow(row));
  }
  return lines.join('\n');
}

export function downloadCsvFile(
  filename: string,
  headers: unknown[] | null,
  rows: unknown[][],
  options: { includeBom?: boolean } = {}
): string {
  const content = buildCsvContent(headers, rows);
  const payload = options.includeBom ? `\uFEFF${content}` : content;
  const blob = new Blob([payload], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return content;
}
