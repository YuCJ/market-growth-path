import type {
  BondRow,
  CapeCanonicalRow,
  PeRow,
  ValuationData,
} from "../data/canonical.ts";
import { BOND_SERIES, MARKETS, type MarketDefinition } from "../markets.ts";

export type Zone = "cheap" | "normal" | "pricey" | "extreme";

export const ZONE_LABEL: Record<Zone, string> = {
  cheap: "便宜",
  normal: "正常",
  pricey: "偏貴",
  extreme: "離譜",
};

/** Shown in place of a zone while a market's own record is shorter than MIN_HISTORY_YEARS. */
export const INSUFFICIENT_HISTORY_LABEL = "歷史不足";

/**
 * Zones by where today's value sits in the market's own history:
 * at or below the 20th percentile is cheap, above the 90th is extreme.
 */
export const PERCENTILE_ZONE_BOUNDS = { cheap: 0.2, normal: 0.7, pricey: 0.9 } as const;

/**
 * Markets other than the US get no zone until their own record spans this
 * long. Each country's normal P/E and P/B differ with its mix of industries,
 * so a fixed threshold borrowed from another market would light the same zone
 * every week for structural reasons.
 */
export const MIN_HISTORY_YEARS = 5;

/** How old each source's latest value may be before the page and alerts call it stale. */
export const STALE_AFTER_DAYS = {
  pe: 14,
  // Monthly averages are dated on the 1st and published weeks after the month ends.
  bond: 100,
  cape: 75,
} as const;

export type ZoneBasis =
  | {
      kind: "cape-percentile";
      cape: number;
      date: string;
      percentile: number;
      historyStart: string;
    }
  | {
      kind: "own-history";
      /** Average of the P/E and P/B percentiles, or the P/E one alone when P/B history is too short. */
      percentile: number;
      pePercentile: number;
      /** Null when the market's P/B record is shorter than MIN_HISTORY_YEARS. */
      pbPercentile: number | null;
      historyYears: number;
    }
  | { kind: "insufficient-history"; historyYears: number };

export type MarketStatus = {
  market: MarketDefinition;
  latestPe: PeRow | null;
  peHistory: PeRow[];
  zone: Zone | null;
  zoneBasis: ZoneBasis | null;
  /** 1 / P/E, in percent: the profit a dollar of the index earns per year. */
  earningsYieldPercent: number | null;
  bond: BondRow | null;
  bondName: string | null;
  /** Earnings yield minus the 10-year government bond yield, in percentage points. */
  spreadPercent: number | null;
  stocksBelowBonds: boolean | null;
};

export type StaleSource = {
  id: string;
  label: string;
  lastDate: string;
  ageDays: number;
  limitDays: number;
};

export type ValuationEvaluation = {
  markets: MarketStatus[];
  cape: {
    latest: CapeCanonicalRow;
    percentile: number;
    excessCapeYieldPercentile: number | null;
  } | null;
  stale: StaleSource[];
};

export function evaluateValuation(
  data: ValuationData,
  now: Date,
): ValuationEvaluation {
  const capeSummary = summarizeCape(data.cape);
  const markets = MARKETS.map((market) => evaluateMarket(market, data, capeSummary));
  return {
    markets,
    cape: capeSummary,
    stale: findStaleSources(data, markets, now),
  };
}

function evaluateMarket(
  market: MarketDefinition,
  data: ValuationData,
  cape: ValuationEvaluation["cape"],
): MarketStatus {
  const peHistory = data.pe
    .filter((row) => row.ticker === market.ticker)
    .sort((a, b) => a.date.localeCompare(b.date));
  const latestPe = peHistory.at(-1) ?? null;

  let zone: Zone | null = null;
  let zoneBasis: ZoneBasis | null = null;
  if (market.id === "us" && cape) {
    zone = zoneFromPercentile(cape.percentile);
    zoneBasis = {
      kind: "cape-percentile",
      cape: cape.latest.cape,
      date: cape.latest.date,
      percentile: cape.percentile,
      historyStart: data.cape[0].date,
    };
  } else if (latestPe) {
    zoneBasis = ownHistoryBasis(peHistory, latestPe);
    zone = zoneBasis.kind === "own-history" ? zoneFromPercentile(zoneBasis.percentile) : null;
  }

  const bond = market.bondCountry
    ? latestBy(data.bonds.filter((row) => row.country === market.bondCountry))
    : null;
  const earningsYieldPercent = latestPe ? 100 / latestPe.pe : null;
  const spreadPercent =
    earningsYieldPercent !== null && bond ? earningsYieldPercent - bond.yieldPercent : null;

  return {
    market,
    latestPe,
    peHistory,
    zone,
    zoneBasis,
    earningsYieldPercent,
    bond,
    bondName: market.bondCountry ? BOND_SERIES[market.bondCountry].name : null,
    spreadPercent,
    stocksBelowBonds: spreadPercent === null ? null : spreadPercent < 0,
  };
}

function ownHistoryBasis(peHistory: PeRow[], latest: PeRow): ZoneBasis {
  const historyYears = yearsBetween(peHistory[0].date, latest.date);
  if (historyYears < MIN_HISTORY_YEARS) {
    return { kind: "insufficient-history", historyYears };
  }
  const pePercentile = percentileRank(
    lastPerMonth(peHistory).map((row) => row.pe),
    latest.pe,
  );

  const pbHistory = lastPerMonth(
    peHistory.filter((row): row is PeRow & { pb: number } => row.pb !== null),
  );
  const pbPercentile =
    latest.pb !== null &&
    pbHistory.length > 0 &&
    yearsBetween(pbHistory[0].date, latest.date) >= MIN_HISTORY_YEARS
      ? percentileRank(
          pbHistory.map((row) => row.pb),
          latest.pb,
        )
      : null;

  return {
    kind: "own-history",
    percentile: pbPercentile === null ? pePercentile : (pePercentile + pbPercentile) / 2,
    pePercentile,
    pbPercentile,
    historyYears,
  };
}

/**
 * Keeps the last row of each calendar month. The backfilled history has about
 * one value a month and the weekly fetch adds four, so without this the
 * recent years would outweigh the older ones in a percentile.
 */
export function lastPerMonth<T extends { date: string }>(sortedRows: readonly T[]): T[] {
  const byMonth = new Map<string, T>();
  for (const row of sortedRows) {
    byMonth.set(row.date.slice(0, 7), row);
  }
  return [...byMonth.values()];
}

function summarizeCape(rows: CapeCanonicalRow[]): ValuationEvaluation["cape"] {
  const latest = latestBy(rows);
  if (!latest) {
    return null;
  }
  const ecyValues = rows
    .map((row) => row.excessCapeYield)
    .filter((value): value is number => value !== null);
  return {
    latest,
    percentile: percentileRank(
      rows.map((row) => row.cape),
      latest.cape,
    ),
    excessCapeYieldPercentile:
      latest.excessCapeYield === null
        ? null
        : percentileRank(ecyValues, latest.excessCapeYield),
  };
}

function findStaleSources(
  data: ValuationData,
  markets: MarketStatus[],
  now: Date,
): StaleSource[] {
  const candidates: Omit<StaleSource, "ageDays">[] = [];
  for (const status of markets) {
    candidates.push({
      id: `pe:${status.market.ticker}`,
      label: `${status.market.ticker} 本益比（iShares）`,
      lastDate: status.latestPe?.date ?? "",
      limitDays: STALE_AFTER_DAYS.pe,
    });
  }
  for (const [country, series] of Object.entries(BOND_SERIES)) {
    candidates.push({
      id: `bond:${country}`,
      label: `${series.name}殖利率（FRED）`,
      lastDate: latestBy(data.bonds.filter((row) => row.country === country))?.date ?? "",
      limitDays: STALE_AFTER_DAYS.bond,
    });
  }
  candidates.push({
    id: "cape:us",
    label: "美國 CAPE（Shiller）",
    lastDate: latestBy(data.cape)?.date ?? "",
    limitDays: STALE_AFTER_DAYS.cape,
  });

  return candidates
    .map((candidate) => ({
      ...candidate,
      ageDays: candidate.lastDate ? daysBetween(candidate.lastDate, now) : Infinity,
    }))
    .filter((candidate) => candidate.ageDays > candidate.limitDays);
}

/**
 * Which month the yield averages, e.g. "2026-10 月平均", and for a month still
 * averaged from daily yields, the last day it includes.
 */
export function describeBondPeriod(bond: BondRow): string {
  const month = `${bond.date.slice(0, 7)} 月平均`;
  if (!bond.throughDate) {
    return month;
  }
  const [, mm, dd] = bond.throughDate.split("-");
  return `${month}，暫定至 ${Number(mm)}/${Number(dd)}`;
}

/** Share of `values` at or below `value`, from 0 to 1. */
export function percentileRank(values: readonly number[], value: number): number {
  if (values.length === 0) {
    throw new Error("percentileRank needs at least one value.");
  }
  return values.filter((candidate) => candidate <= value).length / values.length;
}

export function zoneFromPercentile(percentile: number): Zone {
  if (percentile <= PERCENTILE_ZONE_BOUNDS.cheap) return "cheap";
  if (percentile <= PERCENTILE_ZONE_BOUNDS.normal) return "normal";
  if (percentile <= PERCENTILE_ZONE_BOUNDS.pricey) return "pricey";
  return "extreme";
}

function latestBy<T extends { date: string }>(rows: readonly T[]): T | null {
  let latest: T | null = null;
  for (const row of rows) {
    if (!latest || row.date > latest.date) {
      latest = row;
    }
  }
  return latest;
}

function yearsBetween(start: string, end: string): number {
  return (Date.parse(end) - Date.parse(start)) / (365.2425 * 24 * 60 * 60 * 1000);
}

function daysBetween(isoDate: string, now: Date): number {
  return Math.floor((now.getTime() - Date.parse(isoDate)) / (24 * 60 * 60 * 1000));
}

/** The smallest value that at least `share` of `values` are at or below. */
export function valueAtPercentile(values: readonly number[], share: number): number {
  if (values.length === 0) {
    throw new Error("valueAtPercentile needs at least one value.");
  }
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(share * sorted.length) - 1));
  return sorted[index];
}
