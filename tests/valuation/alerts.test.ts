import { describe, expect, it } from "vitest";
import {
  buildAlertMessages,
  nextAlertState,
  resolveStocksBelowBonds,
  type AlertState,
} from "../../src/dashboards/valuation/analysis/alerts";
import { evaluateValuation } from "../../src/dashboards/valuation/analysis/valuation";
import { NOW, sampleData } from "./fixtures";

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

  it("says what to do when a market becomes cheap, with the commodity caveat for the UK", () => {
    const first = run(null, sampleData());
    const { messages } = run(first.next, sampleData({ uk: 12 }));
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("🟢 英國（EWU）進入便宜區");
    expect(messages[0]).toContain("考慮分批買進 EWU");
    expect(messages[0]).toContain("暫定判斷");
    expect(messages[0]).toContain("原物料");
  });

  it("does not alert between normal and pricey", () => {
    const first = run(null, sampleData({ japan: 18 }));
    expect(run(first.next, sampleData({ japan: 21 })).messages).toEqual([]);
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
