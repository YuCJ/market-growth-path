import type { MarketId } from "../markets.ts";
import {
  describeBondPeriod,
  INSUFFICIENT_HISTORY_LABEL,
  ZONE_LABEL,
  type MarketStatus,
  type ValuationEvaluation,
  type Zone,
} from "./valuation.ts";

/**
 * What the last run already told the user. Alerts fire only when the current
 * evaluation differs from this, so an unchanged market stays quiet every week.
 */
export type AlertState = {
  version: 1;
  markets: Partial<
    Record<MarketId, { zone: Zone | null; stocksBelowBonds: boolean | null }>
  >;
  staleSourceIds: string[];
};

/**
 * The bond comparison only flips once the gap passes this many percentage
 * points, so a market hovering near zero does not alert every week.
 */
export const BOND_SIGNAL_DEADBAND_PERCENT = 0.25;

export function nextAlertState(
  previous: AlertState | null,
  evaluation: ValuationEvaluation,
): AlertState {
  return {
    version: 1,
    markets: Object.fromEntries(
      evaluation.markets.map((status) => [
        status.market.id,
        {
          zone: status.zone,
          stocksBelowBonds: resolveStocksBelowBonds(
            previous?.markets[status.market.id]?.stocksBelowBonds ?? null,
            status.spreadPercent,
          ),
        },
      ]),
    ),
    staleSourceIds: evaluation.stale.map((source) => source.id).sort(),
  };
}

export function resolveStocksBelowBonds(
  previous: boolean | null,
  spreadPercent: number | null,
): boolean | null {
  if (spreadPercent === null) {
    return null;
  }
  if (previous === true) {
    return spreadPercent <= BOND_SIGNAL_DEADBAND_PERCENT;
  }
  if (previous === false) {
    return spreadPercent < -BOND_SIGNAL_DEADBAND_PERCENT;
  }
  return spreadPercent < 0;
}

export function buildAlertMessages(
  previous: AlertState | null,
  next: AlertState,
  evaluation: ValuationEvaluation,
  dashboardUrl?: string,
): string[] {
  const footer = dashboardUrl ? `\n\n詳細數字：${dashboardUrl}` : "";
  if (!previous) {
    return [formatFirstRunSummary(evaluation) + footer];
  }

  const messages: string[] = [];
  for (const status of evaluation.markets) {
    const before = previous.markets[status.market.id];
    if (!before) {
      continue;
    }
    const zoneMessage = formatZoneChange(before.zone, status);
    if (zoneMessage) {
      messages.push(zoneMessage + footer);
    }
    const bondMessage = formatBondChange(
      before.stocksBelowBonds,
      next.markets[status.market.id]?.stocksBelowBonds ?? null,
      status,
    );
    if (bondMessage) {
      messages.push(bondMessage + footer);
    }
  }

  const newlyStale = evaluation.stale.filter(
    (source) => !previous.staleSourceIds.includes(source.id),
  );
  if (newlyStale.length > 0) {
    messages.push(formatStaleSources(newlyStale) + footer);
  }
  return messages;
}

function formatZoneChange(before: Zone | null, status: MarketStatus): string | null {
  const after = status.zone;
  // A market that loses its zone (history too short, or data missing) says
  // nothing here; the stale-source alert covers missing data.
  if (!after || before === after) {
    return null;
  }
  const { market } = status;
  const title = `${market.name}（${market.holdingTicker}）`;
  const reading = `${describeValuation(status)}\n判斷：${before ? ZONE_LABEL[before] : "沒有燈號"} → ${ZONE_LABEL[after]}`;

  if (after === "cheap") {
    return [
      `🟢 ${title}進入便宜區`,
      reading,
      "",
      `代表：${describeBasis(status, "便宜")}`,
      `可以做的事：考慮分批買進 ${market.holdingTicker}，不用一次全部投入。`,
      ...caveats(status),
    ].join("\n");
  }
  if (before === "cheap") {
    return [
      `⚪ ${title}離開便宜區`,
      reading,
      "",
      "代表：撿便宜的價位結束了。",
      `可以做的事：如果正在分批買進 ${market.holdingTicker}，可以先停下來；已經買的部位不用賣。`,
      ...caveats(status),
    ].join("\n");
  }
  if (after === "extreme") {
    return [
      `🔴 ${title}進入離譜區`,
      reading,
      "",
      `代表：${describeBasis(status, "貴")}歷史上從這種價位買進，之後十年以上的報酬通常偏低。這不代表會馬上跌：估值幾乎無法預測 1 到 5 年內的漲跌。`,
      `可以做的事：新資金先不要加碼 ${market.holdingTicker}，考慮放到比較便宜的市場；已經持有的部位不用急著賣。`,
      ...caveats(status),
    ].join("\n");
  }
  if (before === "extreme") {
    return [
      `🟡 ${title}離開離譜區`,
      reading,
      "",
      "代表：價格相對獲利回到比較合理的範圍，但還不算便宜。",
      `可以做的事：可以恢復正常的定期投入 ${market.holdingTicker}。`,
      ...caveats(status),
    ].join("\n");
  }
  // Moving between normal and pricey does not change what to do.
  return null;
}

function formatBondChange(
  before: boolean | null,
  after: boolean | null,
  status: MarketStatus,
): string | null {
  if (before === null || after === null || before === after) {
    return null;
  }
  const { market } = status;
  const ey = formatPercent(status.earningsYieldPercent);
  const bond = formatPercent(status.bond?.yieldPercent ?? null);
  const bondLabel = `${status.bondName}（${status.bond ? describeBondPeriod(status.bond) : ""}）`;

  if (after) {
    return [
      `⚠️ ${market.name}（${market.holdingTicker}）的股票報酬率低於公債`,
      `本益比 ${formatNumber(status.latestPe?.pe ?? null)}，換算股票報酬率 ${ey}；${bondLabel} ${bond}`,
      "",
      `代表：用現在的價格買 ${market.holdingTicker}，公司每年替你賺到的獲利約是投入金額的 ${ey}（1 ÷ 本益比），比買${status.bondName}穩拿的 ${bond} 利息還少。等於承擔股票會大跌的風險，回報卻不比沒風險的公債高。${market.id === "us" ? "美股歷史上很少見，2000 年網路泡沫前後出現過。" : ""}`,
      `可以做的事：新資金先不要加碼 ${market.holdingTicker}，考慮${status.bondName}或其他比較便宜的市場；已經持有的部位不用急著賣。`,
    ].join("\n");
  }
  return [
    `✅ ${market.name}（${market.holdingTicker}）的股票報酬率重新高於公債`,
    `本益比 ${formatNumber(status.latestPe?.pe ?? null)}，換算股票報酬率 ${ey}；${bondLabel} ${bond}`,
    "",
    `代表：現在買 ${market.holdingTicker}，每年獲利又比${status.bondName}的利息高了，股票相對債券重新有吸引力。`,
    "可以做的事：這個警訊解除，回到看「便宜／正常／偏貴／離譜」的判斷就好。",
  ].join("\n");
}

function formatStaleSources(sources: ValuationEvaluation["stale"]): string {
  return [
    "⚠️ 估值資料太久沒更新",
    ...sources.map(
      (source) =>
        `• ${source.label}：最新資料是 ${source.lastDate || "（沒有資料）"}，超過 ${source.limitDays} 天`,
    ),
    "",
    "代表：資料來源可能改版或擋掉了自動抓取，dashboard 上這些市場的判斷是用舊資料算的。",
    "可以做的事：先不要依這些市場的判斷買賣，到 GitHub Actions 看抓資料的步驟有沒有失敗。",
  ].join("\n");
}

function formatFirstRunSummary(evaluation: ValuationEvaluation): string {
  const lines = evaluation.markets.map((status) => {
    const zone = status.zone
      ? ZONE_LABEL[status.zone]
      : status.zoneBasis?.kind === "insufficient-history"
        ? INSUFFICIENT_HISTORY_LABEL
        : "沒有資料";
    const bondNote = status.stocksBelowBonds ? "，⚠️ 股票報酬率低於公債" : "";
    return `• ${status.market.name}（${status.market.holdingTicker}）：${zone}｜${describeValuation(status)}${bondNote}`;
  });
  return [
    "📊 估值監控開始運作，目前狀態：",
    ...lines,
    "",
    "之後只有在某個市場進入或離開「便宜」「離譜」區，或股票報酬率跟公債的高低互換時才會通知。",
  ].join("\n");
}

function describeValuation(status: MarketStatus): string {
  const basis = status.zoneBasis;
  if (basis?.kind === "cape-percentile") {
    return `CAPE ${formatNumber(basis.cape)}，比歷史上 ${formatShare(basis.percentile)} 的月份都高（${basis.historyStart.slice(0, 4)} 年起）`;
  }
  const pb = status.latestPe?.pb ?? null;
  const multiples = `本益比 ${formatNumber(status.latestPe?.pe ?? null)}${pb !== null ? `、股價淨值比 ${pb.toFixed(2)}` : ""}`;
  if (basis?.kind === "own-history") {
    const measures = basis.pbPercentile === null ? "本益比" : "兩者綜合";
    return `${multiples}，${measures}比自己過去 ${Math.floor(basis.historyYears)} 年 ${formatShare(basis.percentile)} 的時間都高`;
  }
  return multiples;
}

function describeBasis(status: MarketStatus, word: "便宜" | "貴"): string {
  const basis = status.zoneBasis;
  if (basis?.kind === "cape-percentile") {
    return `用過去 10 年平均獲利算的本益比（CAPE），跟 ${basis.historyStart.slice(0, 4)} 年以來的美股比起來算${word}。`;
  }
  if (basis?.kind === "own-history") {
    const measures = basis.pbPercentile === null ? "本益比" : "本益比和股價淨值比";
    return `${measures}跟這個市場自己過去 ${Math.floor(basis.historyYears)} 年比起來算${word}。`;
  }
  return `現在的價格相對公司獲利算${word}。`;
}

function caveats(status: MarketStatus): string[] {
  const notes: string[] = [];
  if (status.market.commodityHeavy && status.zone === "cheap") {
    notes.push(
      `注意：${status.market.name}股市以能源、礦業、銀行為主。本益比低，可能是市場認為現在的獲利來自原物料高價、之後會下滑，不一定是真的便宜。`,
    );
  }
  return notes.length > 0 ? ["", ...notes] : [];
}

function formatNumber(value: number | null): string {
  return value === null ? "—" : value.toFixed(1);
}

function formatPercent(value: number | null): string {
  return value === null ? "—" : `${value.toFixed(1)}%`;
}

function formatShare(value: number): string {
  return `${Math.round(value * 100)}%`;
}
