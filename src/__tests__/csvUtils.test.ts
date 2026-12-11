import { describe, expect, it } from 'vitest';
import { buildCsvContent, buildCsvRow, sanitizeCsvCell } from '../lib/csvUtils';

describe('csvUtils formula injection protection', () => {
  it('neutralizes spreadsheet formula prefixes with a leading apostrophe', () => {
    expect(sanitizeCsvCell('=CMD("calc")')).toBe(`"'=CMD(""calc"")"`);
    expect(sanitizeCsvCell('+1+1')).toBe(`"'+1+1"`);
    expect(sanitizeCsvCell('-2+3')).toBe(`"'-2+3"`);
    expect(sanitizeCsvCell('@SUM(1,2)')).toBe(`"'@SUM(1,2)"`);
    expect(sanitizeCsvCell('\t=1+1')).toBe(`"'\t=1+1"`);
    expect(sanitizeCsvCell('\r=1+1')).toBe(`"'\r=1+1"`);
    expect(sanitizeCsvCell('  =1+1')).toBe(`"'  =1+1"`);
  });

  it('escapes quotes cleanly and handles nullish and benign values', () => {
    expect(sanitizeCsvCell(null)).toBe(`""`);
    expect(sanitizeCsvCell(undefined)).toBe(`""`);
    expect(sanitizeCsvCell(42500)).toBe(`"42500"`);
    expect(sanitizeCsvCell('Grand "Heritage", Srinagar')).toBe(`"Grand ""Heritage"", Srinagar"`);
  });

  it('serializes rows and multi-line CSV content safely', () => {
    expect(buildCsvRow(['Guest', '=HYPERLINK("http://evil")', 1200])).toBe(
      `"Guest","'=HYPERLINK(""http://evil"")","1200"`
    );
    expect(buildCsvContent(['Name', 'Note'], [['Ali', '+cmd'], ['Zoya', 'Confirmed']])).toBe(
      `"Name","Note"\n"Ali","'+cmd"\n"Zoya","Confirmed"`
    );
  });
});
