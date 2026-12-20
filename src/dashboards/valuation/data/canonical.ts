import { parseCsvRecords, toCsv } from "../../../shared/csv.ts";
import type { BondCountry, MarketId } from "../markets.ts";

export type PeRow = {
  /** The date iShares measured the P/E on. */
  date: string;
  market: MarketId;
  ticker: string;
  pe: number;
  pb: number | null;
};

export type BondRow = {
  /** First day of the month the average covers. */
  date: string;
  country: BondCountry;
  seriesId: string;
  yieldPercent: number;
  /**
   * Set only on a provisional month averaged from daily yields: the last day
   * included. Absent once the official monthly average is published.
   */
  throughDate?: string;
};

export type CapeCanonicalRow = {
  date: string;
  cape: number;
  excessCapeYield: number | null;
};

export type ValuationData = {
  pe: PeRow[];
  bonds: BondRow[];
  cape: CapeCanonicalRow[];
};

export function peRowsToCsv(rows: PeRow[]): string {
  return toCsv(
    rows.map((row) => ({
      date: row.date,
      market: row.market,
      ticker: row.ticker,
      pe: row.pe,
      pb: row.pb ?? "",
      provider: "ishares",
      source_field: "priceEarnings",
    })),
    ["date", "market", "ticker", "pe", "pb", "provider", "source_field"],
  );
}

export function parsePeCsv(csv: string): PeRow[] {
  return parseCsvRecords(csv).records.map((record) => ({
    date: record.date,
    market: record.market as MarketId,
    ticker: record.ticker,
    pe: requireNumber(record.pe, "pe"),
    pb: optionalNumber(record.pb),
  }));
}

export function bondRowsToCsv(rows: BondRow[]): string {
  return toCsv(
    rows.map((row) => ({
      date: row.date,
      country: row.country,
      yield_percent: row.yieldPercent,
      provider: "fred",
      series_id: row.seriesId,
      through_date: row.throughDate ?? "",
    })),
    ["date", "country", "yield_percent", "provider", "series_id", "through_date"],
  );
}

export function parseBondCsv(csv: string): BondRow[] {
  return parseCsvRecords(csv).records.map((record) => ({
    date: record.date,
    country: record.country as BondCountry,
    seriesId: record.series_id,
    yieldPercent: requireNumber(record.yield_percent, "yield_percent"),
    ...(record.through_date ? { throughDate: record.through_date } : {}),
  }));
}

/** Daily yields as fetched, kept so the provisional month can be rebuilt. */
export function dailyYieldsToCsv(rows: readonly { date: string; value: number }[]): string {
  return toCsv(
    rows.map((row) => ({ date: row.date, yield_percent: row.value })),
    ["date", "yield_percent"],
  );
}

export function parseDailyYieldsCsv(csv: string): { date: string; value: number }[] {
  return parseCsvRecords(csv).records.map((record) => ({
    date: record.date,
    value: requireNumber(record.yield_percent, "yield_percent"),
  }));
}

export function capeRowsToCsv(rows: CapeCanonicalRow[]): string {
  return toCsv(
    rows.map((row) => ({
      date: row.date,
      cape: row.cape,
      excess_cape_yield: row.excessCapeYield ?? "",
      provider: "shiller",
    })),
    ["date", "cape", "excess_cape_yield", "provider"],
  );
}

export function parseCapeCsv(csv: string): CapeCanonicalRow[] {
  return parseCsvRecords(csv).records.map((record) => ({
    date: record.date,
    cape: requireNumber(record.cape, "cape"),
    excessCapeYield: optionalNumber(record.excess_cape_yield),
  }));
}

/**
 * Merges P/E snapshots into one series per ticker. iShares can report the same
 * as-of date in two weekly fetches; the later snapshot wins.
 */
export function mergePeRows(snapshots: PeRow[][]): PeRow[] {
  const byKey = new Map<string, PeRow>();
  for (const rows of snapshots) {
    for (const row of rows) {
      byKey.set(`${row.ticker}|${row.date}`, row);
    }
  }
  return [...byKey.values()].sort(
    (a, b) => a.ticker.localeCompare(b.ticker) || a.date.localeCompare(b.date),
  );
}

function requireNumber(value: string | undefined, column: string): number {
  const parsed = Number(value);
  if (value === undefined || value === "" || !Number.isFinite(parsed)) {
    throw new Error(`Column ${column} must be a number, got "${value ?? ""}".`);
  }
  return parsed;
}

function optionalNumber(value: string | undefined): number | null {
  if (value === undefined || value === "") {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
