type CsvValue = string | number;

export function toCsv<T extends Record<string, CsvValue>>(
  rows: T[],
  columns: readonly (keyof T)[],
): string {
  const header = columns.map(String).join(",");
  const body = rows.map((row) =>
    columns.map((column) => escapeCsvValue(row[column])).join(","),
  );
  return [header, ...body].join("\n") + "\n";
}

function escapeCsvValue(value: CsvValue): string {
  const raw = typeof value === "number" ? formatNumber(value) : value;
  if (/[",\n\r]/.test(raw)) {
    return `"${raw.replaceAll('"', '""')}"`;
  }
  return raw;
}

function formatNumber(value: number): string {
  if (Number.isInteger(value)) {
    return String(value);
  }
  return value.toFixed(6).replace(/\.?0+$/, "");
}

export function splitCsvLine(line: string): string[] {
  const values: string[] = [];
  let current = "";
  let quoted = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];
    if (char === '"' && quoted && next === '"') {
      current += '"';
      index += 1;
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (char === "," && !quoted) {
      values.push(current);
      current = "";
      continue;
    }
    current += char;
  }

  values.push(current);
  return values;
}

/** Parses a header-first CSV into string records keyed by column name. */
export function parseCsvRecords(csv: string): {
  headers: string[];
  records: Record<string, string>[];
} {
  const [headerLine, ...lines] = csv.trim().split(/\r?\n/);
  if (!headerLine) {
    return { headers: [], records: [] };
  }
  const headers = splitCsvLine(headerLine);
  const records = lines
    .filter((line) => line.trim())
    .map((line) => {
      const values = splitCsvLine(line);
      return Object.fromEntries(
        headers.map((header, index) => [header, values[index] ?? ""]),
      );
    });
  return { headers, records };
}
