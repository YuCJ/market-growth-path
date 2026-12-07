export type MonthlyValue = { date: string; value: number };

/** Parses FRED's `fredgraph.csv` download; missing observations are written as ".". */
export function parseFredCsv(csv: string): MonthlyValue[] {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  if (!header || !/^(observation_date|DATE),/i.test(header)) {
    throw new Error(`Unexpected FRED CSV header: ${header ?? "(empty)"}`);
  }
  const rows: MonthlyValue[] = [];
  for (const line of lines) {
    const [date, raw] = line.split(",");
    const value = Number(raw);
    if (!date || raw === "." || raw === undefined || !Number.isFinite(value)) {
      continue;
    }
    rows.push({ date, value });
  }
  if (rows.length === 0) {
    throw new Error("FRED CSV has no observations.");
  }
  return rows;
}
