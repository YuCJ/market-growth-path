import { describe, expect, it } from "vitest";
import {
  describeBondPeriod,
  evaluateValuation,
  lastPerMonth,
  percentileRank,
  valueAtPercentile,
} from "../../src/dashboards/valuation/analysis/valuation";
import { NOW, bondRow, capeHistory, peRow, sampleData, withHistory } from "./fixtures";

const byId = (data: ReturnType<typeof sampleData>) =>
  Object.fromEntries(evaluateValuation(data, NOW).markets.map((status) => [status.market.id, status]));

describe("bond period label", () => {
  it("names the month, and the last day for a provisional month", () => {
    expect(describeBondPeriod(bondRow("us", "2026-10-01", 4.1))).toBe("2026-10 月平均");
    expect(describeBondPeriod({ ...bondRow("us", "2026-12-01", 4.1), throughDate: "2026-12-18" })).toBe(
      "2026-12 月平均，暫定至 12/18",
    );
  });
});

describe("valuation zones", () => {
  it("judges the US by where CAPE sits in its own history", () => {
    const data = sampleData();
    data.cape = capeHistory(99, 50); // 50 is at the 50th percentile of 1..99 plus itself
    expect(byId(data).us.zone).toBe("normal");
    data.cape = capeHistory(99, 120);
    expect(byId(data).us).toMatchObject({ zone: "extreme", zoneBasis: { kind: "cape-percentile", percentile: 1 } });
    data.cape = capeHistory(99, 5);
    expect(byId(data).us.zone).toBe("cheap");
  });

  it("gives markets outside the US no zone until they have five years of their own record", () => {
    // Even a P/E that would look cheap by US standards stays unjudged.
    for (const market of ["developed-ex-us", "uk", "japan", "canada"] as const) {
      expect(byId(sampleData({ [market]: 8 }))[market]).toMatchObject({
        zone: null,
        zoneBasis: { kind: "insufficient-history" },
      });
    }
  });

  it("judges a market by its own P/E percentile when its P/B record is too short", () => {
    // 24 history values (14, 16, 18, 20 six times) plus the latest one.
    const data = withHistory(sampleData({ japan: 14 }), "japan", { pb: false });
    expect(byId(data).japan).toMatchObject({
      zone: "normal",
      zoneBasis: { kind: "own-history", pePercentile: 7 / 25, pbPercentile: null, percentile: 7 / 25 },
    });
    data.pe.push(peRow("japan", "2026-12-11", 13, 1.3));
    expect(byId(data).japan.zone).toBe("cheap");
  });

  it("averages the P/E and P/B percentiles once both records are long enough", () => {
    // P/E 18 sits at 19/25 of its history, P/B 1.3 below all of its history.
    const data = withHistory(sampleData({ uk: 18 }, { uk: 1.3 }), "uk");
    const { zoneBasis, zone } = byId(data).uk;
    expect(zoneBasis).toMatchObject({ kind: "own-history", pePercentile: 19 / 25, pbPercentile: 1 / 25 });
    expect(zoneBasis?.kind === "own-history" && zoneBasis.percentile).toBeCloseTo(0.4);
    expect(zone).toBe("normal");
  });

  it("compares the earnings yield with the country's 10-year bond", () => {
    const markets = byId(sampleData({ us: 25, uk: 20 }));
    expect(markets.us.earningsYieldPercent).toBeCloseTo(4);
    expect(markets.us.spreadPercent).toBeCloseTo(-1.1);
    expect(markets.us.stocksBelowBonds).toBe(true);
    expect(markets.uk.stocksBelowBonds).toBe(false);
    expect(markets["developed-ex-us"]).toMatchObject({ bond: null, stocksBelowBonds: null });
  });

  it("lists sources whose latest value is too old", () => {
    const data = sampleData();
    data.pe = data.pe.map((row) => (row.ticker === "EWC" ? { ...row, date: "2026-11-01" } : row));
    data.bonds = data.bonds.filter((row) => row.country !== "japan");
    const stale = evaluateValuation(data, NOW).stale.map((source) => source.id);
    expect(stale).toEqual(["pe:EWC", "bond:japan"]);
  });

  it("counts each month once, so weekly snapshots do not outweigh monthly backfill", () => {
    const data = withHistory(sampleData({ canada: 13 }), "canada", { pb: false });
    // Five December snapshots count as one month: 24 history months plus December.
    for (const day of ["2026-12-11", "2026-12-18", "2026-12-25"]) {
      data.pe.splice(-1, 0, peRow("canada", day, 30));
    }
    data.pe.push(peRow("canada", "2026-12-31", 13));
    expect(byId(data).canada.zoneBasis).toMatchObject({ pePercentile: 1 / 25 });
    expect(lastPerMonth([{ date: "2026-11-30" }, { date: "2026-12-04" }, { date: "2026-12-11" }])).toEqual([
      { date: "2026-11-30" },
      { date: "2026-12-11" },
    ]);
  });

  it("computes percentiles from the share of values at or below", () => {
    expect(percentileRank([1, 2, 3, 4], 2)).toBe(0.5);
    expect(valueAtPercentile([4, 1, 3, 2, 5, 6, 7, 8, 9, 10], 0.9)).toBe(9);
  });
});
