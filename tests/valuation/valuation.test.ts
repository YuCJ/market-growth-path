import { describe, expect, it } from "vitest";
import {
  evaluateValuation,
  percentileRank,
  valueAtPercentile,
  zoneFromProvisionalPe,
} from "../../src/dashboards/valuation/analysis/valuation";
import { NOW, capeHistory, peRow, sampleData } from "./fixtures";

const byId = (data: ReturnType<typeof sampleData>) =>
  Object.fromEntries(evaluateValuation(data, NOW).markets.map((status) => [status.market.id, status]));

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

  it("uses the provisional P/E bands while a market has under five years of history", () => {
    expect(byId(sampleData({ uk: 12 })).uk).toMatchObject({ zone: "cheap", zoneBasis: { kind: "pe-fixed" } });
    expect([12.9, 13, 19.9, 20, 24.9, 25].map(zoneFromProvisionalPe)).toEqual([
      "cheap", "normal", "normal", "pricey", "pricey", "extreme",
    ]);
  });

  it("switches to the market's own P/E percentile after five years", () => {
    const data = sampleData();
    data.pe = data.pe.filter((row) => row.market !== "japan");
    for (let year = 2020; year <= 2025; year += 1) {
      for (const pe of [14, 16, 18, 20]) {
        data.pe.push(peRow("japan", `${year}-0${(pe - 12) / 2}-01`, pe));
      }
    }
    data.pe.push(peRow("japan", "2026-12-04", 14));
    expect(byId(data).japan).toMatchObject({ zone: "normal", zoneBasis: { kind: "pe-percentile" } });
    data.pe.push(peRow("japan", "2026-12-11", 13));
    expect(byId(data).japan.zone).toBe("cheap");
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

  it("computes percentiles from the share of values at or below", () => {
    expect(percentileRank([1, 2, 3, 4], 2)).toBe(0.5);
    expect(valueAtPercentile([4, 1, 3, 2, 5, 6, 7, 8, 9, 10], 0.9)).toBe(9);
  });
});
