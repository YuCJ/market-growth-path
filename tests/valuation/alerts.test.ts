import { describe, expect, it } from "vitest";
import {
  buildAlertMessages,
  nextAlertState,
  resolveStocksBelowBonds,
  type AlertState,
} from "../../src/dashboards/valuation/analysis/alerts";
import { evaluateValuation } from "../../src/dashboards/valuation/analysis/valuation";
import { NOW, sampleData, withHistory } from "./fixtures";

function run(previous: AlertState | null, data: ReturnType<typeof sampleData>) {
  const evaluation = evaluateValuation(data, NOW);
  const next = nextAlertState(previous, evaluation);
  return { next, messages: buildAlertMessages(previous, next, evaluation, "https://example.test/valuation/") };
}

describe("valuation alerts", () => {
  it("sends one summary on the first run", () => {
    const { messages } = run(null, sampleData());
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("估值監控開始運作");
    expect(messages[0]).toContain("https://example.test/valuation/");
  });

  it("stays quiet when nothing changed", () => {
    const first = run(null, sampleData());
    expect(run(first.next, sampleData()).messages).toEqual([]);
  });

  it("marks markets without enough history in the first-run summary", () => {
    const [summary] = run(null, sampleData()).messages;
    expect(summary).toContain("• 英國（EWU）：歷史不足｜本益比 18.0、股價淨值比 1.80");
  });

  it("says what to do when a market becomes cheap, with the commodity caveat for the UK", () => {
    const first = run(null, withHistory(sampleData({ uk: 15 }), "uk"));
    const { messages } = run(first.next, withHistory(sampleData({ uk: 12 }, { uk: 1.2 }), "uk"));
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("🟢 英國（EWU）進入便宜區");
    expect(messages[0]).toContain("判斷：正常 → 便宜");
    expect(messages[0]).toContain("考慮分批買進 EWU");
    expect(messages[0]).toContain("本益比和股價淨值比跟這個市場自己過去 6 年比起來算便宜");
    expect(messages[0]).toContain("原物料");
  });

  it("alerts when a market's first zone after gaining enough history is cheap", () => {
    const first = run(null, sampleData({ japan: 12 }));
    const { messages } = run(first.next, withHistory(sampleData({ japan: 12 }, { japan: 1.2 }), "japan"));
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("判斷：沒有燈號 → 便宜");
  });

  it("stays quiet when a market's old zone gives way to insufficient history", () => {
    const old: AlertState = {
      version: 1,
      markets: {
        us: { zone: "normal", stocksBelowBonds: true },
        "developed-ex-us": { zone: "normal", stocksBelowBonds: null },
        uk: { zone: "cheap", stocksBelowBonds: false },
        japan: { zone: "extreme", stocksBelowBonds: false },
        canada: { zone: "pricey", stocksBelowBonds: false },
      },
      staleSourceIds: [],
    };
    const { messages, next } = run(old, sampleData());
    expect(messages).toEqual([]);
    expect(next.markets.uk?.zone).toBeNull();
  });

  it("does not alert between normal and pricey", () => {
    const first = run(null, withHistory(sampleData({ japan: 15 }), "japan"));
    expect(first.next.markets.japan?.zone).toBe("normal");
    const second = run(first.next, withHistory(sampleData({ japan: 19 }), "japan"));
    expect(second.next.markets.japan?.zone).toBe("pricey");
    expect(second.messages).toEqual([]);
  });

  it("explains the bond warning in plain terms", () => {
    const first = run(null, sampleData({ canada: 20 }));
    const { messages } = run(first.next, sampleData({ canada: 30 }));
    const bond = messages.find((message) => message.includes("低於公債"));
    expect(bond).toContain("比買加拿大 10 年公債穩拿的 3.9% 利息還少");
    expect(bond).toContain("新資金先不要加碼 EWC");
  });

  it("does not flip the bond comparison inside the 0.25 point band", () => {
    expect(resolveStocksBelowBonds(false, -0.2)).toBe(false);
    expect(resolveStocksBelowBonds(false, -0.3)).toBe(true);
    expect(resolveStocksBelowBonds(true, 0.2)).toBe(true);
    expect(resolveStocksBelowBonds(true, 0.3)).toBe(false);
    expect(resolveStocksBelowBonds(null, -0.01)).toBe(true);
  });

  it("warns once when a source goes stale", () => {
    const first = run(null, sampleData());
    const stale = sampleData();
    stale.cape = stale.cape.map((row) => ({ ...row, date: row.date < "2026" ? row.date : "2026-06-01" }));
    const second = run(first.next, stale);
    expect(second.messages.some((message) => message.includes("估值資料太久沒更新"))).toBe(true);
    expect(run(second.next, stale).messages).toEqual([]);
  });
});
