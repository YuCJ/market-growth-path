import type { BondRow, CapeCanonicalRow, PeRow, ValuationData } from "../../src/dashboards/valuation/data/canonical";
import type { MarketId } from "../../src/dashboards/valuation/markets";

const TICKERS: Record<MarketId, string> = {
  us: "IVV",
  "developed-ex-us": "IDEV",
  uk: "EWU",
  japan: "EWJ",
  canada: "EWC",
};

export function peRow(market: MarketId, date: string, pe: number): PeRow {
  return { date, market, ticker: TICKERS[market], pe, pb: null };
}

export function bondRow(country: BondRow["country"], date: string, yieldPercent: number): BondRow {
  return { date, country, seriesId: `TEST-${country}`, yieldPercent };
}

/** CAPE values 1..n, one per month from 1900, then `latest` as the final month. */
export function capeHistory(n: number, latest: number, latestDate = "2026-11-01"): CapeCanonicalRow[] {
  const rows: CapeCanonicalRow[] = Array.from({ length: n }, (_, index) => ({
    date: `${1900 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}-01`,
    cape: index + 1,
    excessCapeYield: 0.02,
  }));
  rows.push({ date: latestDate, cape: latest, excessCapeYield: 0.01 });
  return rows;
}

export function sampleData(overrides: Partial<Record<MarketId, number>> = {}): ValuationData {
  const date = "2026-12-04";
  const pe = { us: 27, "developed-ex-us": 19, uk: 18, japan: 18.5, canada: 20.5, ...overrides };
  return {
    pe: (Object.keys(pe) as MarketId[]).map((market) => peRow(market, date, pe[market])),
    bonds: [
      bondRow("us", "2026-10-01", 5.1),
      bondRow("uk", "2026-10-01", 4.5),
      bondRow("japan", "2026-10-01", 2.7),
      bondRow("canada", "2026-10-01", 3.9),
    ],
    cape: capeHistory(99, 50),
  };
}

export const NOW = new Date("2026-12-08T00:00:00Z");
