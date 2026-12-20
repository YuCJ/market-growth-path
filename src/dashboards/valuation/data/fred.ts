export type MonthlyValue = { date: string; value: number };

/**
 * Parses the JSON body of FRED's `fred/series/observations` API endpoint.
 * Missing observations have the value ".".
 */
export function parseFredObservationsJson(json: string): MonthlyValue[] {
  const body = JSON.parse(json) as { observations?: unknown };
  if (!Array.isArray(body.observations)) {
    throw new Error("FRED response has no observations array.");
  }
  const rows: MonthlyValue[] = [];
  for (const item of body.observations as { date?: unknown; value?: unknown }[]) {
    const date = typeof item.date === "string" ? item.date : "";
    const raw = typeof item.value === "string" ? item.value : ".";
    const value = Number(raw);
    if (!date || raw === "." || !Number.isFinite(value)) {
      continue;
    }
    rows.push({ date, value });
  }
  if (rows.length === 0) {
    throw new Error("FRED response has no observations.");
  }
  return rows;
}

/**
 * Averages daily yields into one row per month for the months after
 * `afterMonthDate` (the first day of the last month already published as a
 * monthly average). `throughDate` is the last daily observation in each month.
 */
export function provisionalMonthlyAverages(
  daily: readonly MonthlyValue[],
  afterMonthDate: string,
): { date: string; value: number; throughDate: string }[] {
  const afterMonth = afterMonthDate.slice(0, 7);
  const byMonth = new Map<string, MonthlyValue[]>();
  for (const row of daily) {
    const month = row.date.slice(0, 7);
    if (month > afterMonth) {
      byMonth.set(month, [...(byMonth.get(month) ?? []), row]);
    }
  }
  return [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, rows]) => ({
      date: `${month}-01`,
      value: Math.round((rows.reduce((sum, row) => sum + row.value, 0) / rows.length) * 10_000) / 10_000,
      throughDate: rows.reduce((latest, row) => (row.date > latest ? row.date : latest), ""),
    }));
}
