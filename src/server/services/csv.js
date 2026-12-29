const UTF8_BOM = '\uFEFF';

export class CsvError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CsvError';
  }
}

export function stripBom(text) {
  if (typeof text !== 'string') return '';
  return text.startsWith(UTF8_BOM) ? text.slice(1) : text;
}

export function parseCsv(text) {
  const input = stripBom(String(text ?? ''));
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === ',') {
      row.push(field);
      field = '';
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') {
        i += 1;
      }
      row.push(field);
      field = '';
      if (row.some((cell) => cell !== '')) {
        rows.push(row);
      }
      row = [];
      continue;
    }

    field += ch;
  }

  if (inQuotes) {
    throw new CsvError('ملف CSV غير صالح: علامات الاقتباس غير مغلقة.');
  }

  row.push(field);
  if (row.some((cell) => cell !== '')) {
    rows.push(row);
  }

  return rows;
}

export function normalizeHeaderCell(value) {
  return String(value ?? '').trim().toLowerCase();
}

export function validateHeaders(actualHeaders, expectedHeaders) {
  const actual = actualHeaders.map(normalizeHeaderCell);
  const expected = expectedHeaders.map(normalizeHeaderCell);
  if (actual.length !== expected.length) {
    return false;
  }
  return expected.every((header, index) => actual[index] === header);
}

export function toCsv(rows) {
  const escape = (value) => {
    const str = value === null || value === undefined ? '' : String(value);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  return rows.map((row) => row.map(escape).join(',')).join('\r\n') + '\r\n';
}

export function formulaSafeValue(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export function csvResponse(res, filename, rows) {
  const body = UTF8_BOM + toCsv(rows);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  return res.status(200).send(body);
}
