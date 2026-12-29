/**
 * Clean, zero-dependency Excel (.xls SpreadsheetML multi-sheet workbook & CSV) export/import utilities.
 * Escapes XML entities strictly to prevent injection and avoids third-party prototype pollution issues.
 */

function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export interface WorkbookSheet {
  name: string;
  rows: Record<string, unknown>[];
}

export function downloadExcelWorkbook(filename: string, sheets: WorkbookSheet[]): void {
  const worksheetXml = sheets
    .map((sheet) => {
      const safeName = escapeXml(sheet.name.slice(0, 31));
      const headers = sheet.rows.length > 0 ? Object.keys(sheet.rows[0]) : ['Message'];
      const headerRow = `<Row>${headers
        .map((h) => `<Cell><Data ss:Type="String">${escapeXml(h)}</Data></Cell>`)
        .join('')}</Row>`;
      const dataRows = sheet.rows
        .map((row) => {
          const cells = headers
            .map((h) => {
              const val = row[h];
              const isNum = typeof val === 'number' && Number.isFinite(val);
              return `<Cell><Data ss:Type="${isNum ? 'Number' : 'String'}">${escapeXml(val)}</Data></Cell>`;
            })
            .join('');
          return `<Row>${cells}</Row>`;
        })
        .join('');
      return `<Worksheet ss:Name="${safeName}"><Table>${headerRow}${dataRows}</Table></Worksheet>`;
    })
    .join('');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
${worksheetXml}
</Workbook>`;

  const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.xls') || filename.endsWith('.csv') ? filename : `${filename}.xls`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Parses CSV or SpreadsheetML XML exported from Excel into plain row objects.
 */
export function parseTabularImport(text: string): Record<string, string>[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  // Handle SpreadsheetML XML (.xls exported by Sunrise OS or Excel)
  if (trimmed.startsWith('<?xml') || trimmed.includes('<Workbook')) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(trimmed, 'application/xml');
    const rows = Array.from(doc.getElementsByTagName('Row'));
    if (rows.length < 2) return [];
    const extract = (rowEl: Element) =>
      Array.from(rowEl.getElementsByTagName('Data')).map((d) => (d.textContent || '').trim());
    const headers = extract(rows[0]);
    return rows.slice(1).map((r) => {
      const vals = extract(r);
      const obj: Record<string, string> = {};
      headers.forEach((h, i) => {
        if (h) obj[h] = vals[i] ?? '';
      });
      return obj;
    });
  }

  // Handle CSV / TSV
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const sep = lines[0].includes('\t') ? '\t' : ',';
  const splitLine = (line: string) =>
    line
      .split(sep)
      .map((cell) => cell.trim().replace(/^"|"$/g, ''));

  const headers = splitLine(lines[0]);
  return lines.slice(1).map((line) => {
    const vals = splitLine(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (h) obj[h] = vals[i] ?? '';
    });
    return obj;
  });
}
