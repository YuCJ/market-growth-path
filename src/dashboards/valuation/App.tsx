import type { EChartsOption } from "echarts";
import type { ReactNode } from "react";
import { useMemo } from "react";
import { Chart } from "../../shared/Chart";
import {
  INSUFFICIENT_HISTORY_LABEL,
  MIN_HISTORY_YEARS,
  PERCENTILE_ZONE_BOUNDS,
  ZONE_LABEL,
  describeBondPeriod,
  evaluateValuation,
  valueAtPercentile,
  type MarketStatus,
  type ValuationEvaluation,
  type Zone,
} from "./analysis/valuation";
import type { ValuationData } from "./data/canonical";
import { loadValuationData } from "./data/loadData";

const ZONE_STYLE: Record<Zone, string> = {
  cheap: "bg-emerald-100 text-emerald-800 ring-emerald-300",
  normal: "bg-slate-100 text-slate-700 ring-slate-300",
  pricey: "bg-amber-100 text-amber-800 ring-amber-300",
  extreme: "bg-red-100 text-red-800 ring-red-300",
};

const INSUFFICIENT_HISTORY_STYLE = "bg-white text-slate-500 ring-slate-300";
const INSUFFICIENT_HISTORY_COLOR = "#cbd5e1";

const ZONE_COLOR: Record<Zone, string> = {
  cheap: "#059669",
  normal: "#64748b",
  pricey: "#d97706",
  extreme: "#dc2626",
};

const MARKET_COLORS = ["#2563eb", "#0f766e", "#7c3aed", "#db2777", "#b45309"];

export default function App({
  data: providedData,
  now: providedNow,
}: {
  data?: ValuationData;
  now?: Date;
} = {}) {
  const data = useMemo(() => providedData ?? loadValuationData(), [providedData]);
  const now = useMemo(() => providedNow ?? new Date(), [providedNow]);
  const evaluation = useMemo(() => evaluateValuation(data, now), [data, now]);
  const latestPeDate = data.pe.reduce((latest, row) => (row.date > latest ? row.date : latest), "");

  return (
    <main className="min-h-screen bg-slate-50 text-slate-950">
      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8">
        <header className="border-b border-slate-200 pb-5">
          <a className="text-sm text-slate-500 hover:text-teal-700" href="../">
            ← 所有 dashboard
          </a>
          <p className="mt-3 text-sm font-semibold uppercase tracking-wide text-teal-700">
            Market Valuation Monitor
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-normal text-slate-950">
            大盤 ETF 現在貴不貴
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-600">
            每個市場只跟自己的歷史比，判斷現在是便宜、正常、偏貴還是離譜；另外比較股票報酬率跟公債殖利率。這是長期報酬的參考，不是買賣時機的訊號。
            本益比資料日期 {latestPeDate || "—"}。
          </p>
        </header>

        {evaluation.stale.length > 0 ? <StaleBanner evaluation={evaluation} /> : null}

        <section className="grid gap-4 py-5 md:grid-cols-2 xl:grid-cols-3">
          {evaluation.markets.map((status) => (
            <MarketCard key={status.market.id} status={status} />
          ))}
          <ZoneLegend />
        </section>

        <section className="grid gap-5 pb-5 xl:grid-cols-2">
          <Panel
            title="美股 CAPE（1881 年至今）"
            note="CAPE = 價格 ÷ 過去 10 年平均實質獲利，可以抹平景氣循環。虛線是歷史上 20%、70%、90% 的位置，也就是便宜、正常、偏貴、離譜的分界。"
          >
            <Chart option={buildCapeChart(data)} height={360} />
          </Panel>
          <Panel
            title="股票報酬率 vs 10 年公債殖利率"
            note="股票報酬率 = 1 ÷ 本益比：用現在價格買進，公司每年替你賺到的獲利佔投入金額的比例。低於公債代表承擔股票風險，回報卻不比公債高。"
          >
            <Chart option={buildYieldComparisonChart(evaluation)} height={360} />
          </Panel>
          <Panel
            title="美股超額 CAPE 殖利率（Shiller ECY）"
            note="Shiller 自己的「股票比債券划算多少」：1 ÷ CAPE 減去扣掉通膨後的 10 年公債殖利率。越低代表股票相對債券越不划算。"
          >
            <Chart option={buildExcessCapeYieldChart(data)} height={320} />
          </Panel>
          <Panel
            title="各市場本益比紀錄"
            note={`iShares 只公布當下的本益比和股價淨值比，沒有歷史，這裡是每週自己存下來的紀錄。美國以外的市場要等紀錄滿 ${MIN_HISTORY_YEARS} 年才有燈號。`}
          >
            <Chart option={buildPeHistoryChart(evaluation)} height={320} />
          </Panel>
          <Panel
            title="各市場目前估值並排（只供參考，不是燈號）"
            note="各國產業組成不同：美國科技股多，本益比和股價淨值比天生偏高；英國、加拿大銀行和能源股多，天生偏低。所以這張表的高低大多反映產業結構，不代表哪裡比較便宜。股東權益報酬率高的市場，股價淨值比本來就該比較高。"
          >
            <CrossMarketTable markets={evaluation.markets} />
          </Panel>
        </section>

        <section className="grid gap-4 pb-10 md:grid-cols-2">
          <Explanation title="判斷方式">
            美國用 CAPE 在 1881 年以來的歷史百分位數：20% 以下算便宜，70% 以下正常，90% 以下偏貴，再上去算離譜。其他市場用同樣的門檻，看本益比和股價淨值比在自己過去紀錄中的位置（兩者平均）。研究發現這兩個指標最能預測各國之後十年以上的報酬。每個國家的「正常水準」不同，不能拿美股的數字去套，所以紀錄滿 {MIN_HISTORY_YEARS} 年之前先不亮燈。
          </Explanation>
          <Explanation title="能告訴你什麼、不能告訴你什麼">
            估值高，代表之後十年以上的報酬通常偏低；但它幾乎無法預測 1 到 5 年內的漲跌，美股 CAPE 從 2017 年就超過 30，之後還漲了好幾年。所以「離譜」的意思是新資金少放一點，不是馬上賣掉。
          </Explanation>
          <Explanation title="便宜不一定真的便宜">
            英國和加拿大以能源、礦業、銀行為主。原物料價格高的時候獲利暴增、本益比變低，市場可能已經預期獲利會回落。這兩個市場出現「便宜」時，要先確認是不是獲利高峰。
          </Explanation>
          <Explanation title="資料來源">
            本益比：iShares 產品頁（IVV、IDEV、EWU、EWJ、EWC），同一家發行商用同一套算法，可以互相比較，但跟新聞常見的數字（例如 S&P 官方或 MSCI）會有差距。公債：FRED 上的 OECD 各國 10 年公債月平均。CAPE：Robert Shiller 的公開資料。每週日自動更新。
          </Explanation>
        </section>
      </div>
    </main>
  );
}

function MarketCard({ status }: { status: MarketStatus }) {
  const { market, zone, zoneBasis, latestPe } = status;
  return (
    <article className="rounded border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-950">{market.name}</h2>
          <p className="text-xs text-slate-500">
            持有 {market.holdingTicker}
            {market.holdingTicker !== market.ticker ? `｜數據來自 ${market.ticker}` : ""}
          </p>
        </div>
        {zone ? (
          <span
            className={`rounded-full px-3 py-1 text-sm font-semibold ring-1 ${ZONE_STYLE[zone]}`}
          >
            {ZONE_LABEL[zone]}
          </span>
        ) : zoneBasis?.kind === "insufficient-history" ? (
          <span
            className={`rounded-full px-3 py-1 text-sm font-semibold ring-1 ${INSUFFICIENT_HISTORY_STYLE}`}
          >
            {INSUFFICIENT_HISTORY_LABEL}
          </span>
        ) : (
          <span className="text-sm text-slate-400">沒有資料</span>
        )}
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
        {zoneBasis?.kind === "cape-percentile" ? (
          <Stat
            label="CAPE"
            value={zoneBasis.cape.toFixed(1)}
            note={`比 ${zoneBasis.historyStart.slice(0, 4)} 年以來 ${formatShare(zoneBasis.percentile)} 的月份都高`}
          />
        ) : null}
        <Stat
          label="本益比"
          value={latestPe ? latestPe.pe.toFixed(1) : "—"}
          note={
            zoneBasis?.kind === "own-history"
              ? `自己歷史的 ${formatShare(zoneBasis.pePercentile)}`
              : latestPe?.date
          }
        />
        <Stat
          label="股價淨值比"
          value={latestPe?.pb != null ? latestPe.pb.toFixed(2) : "—"}
          note={
            zoneBasis?.kind === "own-history" && zoneBasis.pbPercentile !== null
              ? `自己歷史的 ${formatShare(zoneBasis.pbPercentile)}`
              : undefined
          }
        />
        <Stat
          label="股票報酬率"
          value={formatPercent(status.earningsYieldPercent)}
          note="1 ÷ 本益比"
        />
        <Stat
          label={status.bondName ?? "10 年公債"}
          value={status.bond ? formatPercent(status.bond.yieldPercent) : "—"}
          note={status.bond ? describeBondPeriod(status.bond) : "跨多國，沒有單一公債可比"}
        />
      </dl>

      {status.stocksBelowBonds ? (
        <p className="mt-3 rounded bg-red-50 px-3 py-2 text-sm leading-6 text-red-800">
          ⚠️ 股票報酬率比公債低 {formatPoints(status.spreadPercent)}：買股票承擔下跌風險，每年獲利卻比穩拿的公債利息少。
        </p>
      ) : status.spreadPercent !== null ? (
        <p className="mt-3 text-sm leading-6 text-slate-600">
          股票報酬率比公債高 {formatPoints(status.spreadPercent)}。
        </p>
      ) : null}

      <p className="mt-3 text-xs leading-5 text-slate-500">{describeBasis(status)}</p>
      {market.commodityHeavy ? (
        <p className="mt-1 text-xs leading-5 text-slate-500">
          以能源、礦業、銀行為主，本益比低可能只是獲利處於高峰。
        </p>
      ) : null}
    </article>
  );
}

function describeBasis(status: MarketStatus): string {
  const basis = status.zoneBasis;
  if (!basis) {
    return "還沒有資料可以判斷。";
  }
  if (basis.kind === "cape-percentile") {
    return "依 CAPE 在美股 1881 年以來歷史中的位置判斷。";
  }
  if (basis.kind === "own-history") {
    const measures = basis.pbPercentile === null ? "本益比" : "本益比和股價淨值比";
    return `依${measures}在自己過去 ${Math.floor(basis.historyYears)} 年紀錄中的位置判斷（綜合 ${formatShare(basis.percentile)}）。`;
  }
  return `自己的紀錄只有 ${formatYears(basis.historyYears)}，要滿 ${MIN_HISTORY_YEARS} 年才能判斷貴不貴。在那之前可以先看下面跟公債的比較。`;
}

function CrossMarketTable({ markets }: { markets: MarketStatus[] }) {
  const rows = markets
    .filter((status) => status.latestPe)
    .sort((a, b) => (a.latestPe?.pe ?? 0) - (b.latestPe?.pe ?? 0));
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
          <th className="py-2 font-medium">市場</th>
          <th className="py-2 text-right font-medium">本益比</th>
          <th className="py-2 text-right font-medium">股價淨值比</th>
          <th className="py-2 text-right font-medium">股東權益報酬率</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((status) => {
          const { pe, pb } = status.latestPe!;
          return (
            <tr key={status.market.id} className="border-b border-slate-100">
              <td className="py-2">
                {status.market.name}
                <span className="ml-1 text-xs text-slate-500">{status.market.ticker}</span>
              </td>
              <td className="py-2 text-right tabular-nums">{pe.toFixed(1)}</td>
              <td className="py-2 text-right tabular-nums">{pb !== null ? pb.toFixed(2) : "—"}</td>
              <td className="py-2 text-right tabular-nums">
                {pb !== null ? formatPercent((pb / pe) * 100) : "—"}
              </td>
            </tr>
          );
        })}
      </tbody>
      <tfoot>
        <tr>
          <td colSpan={4} className="pt-2 text-xs leading-5 text-slate-500">
            依本益比由低到高排列。股東權益報酬率 = 股價淨值比 ÷ 本益比，是公司用股東的錢一年賺多少。
          </td>
        </tr>
      </tfoot>
    </table>
  );
}

function StaleBanner({ evaluation }: { evaluation: ValuationEvaluation }) {
  return (
    <div className="mt-5 rounded border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-900">
      <p className="font-semibold">⚠️ 部分資料太久沒更新，相關市場的判斷可能已經不準：</p>
      <ul className="mt-1 list-disc pl-5">
        {evaluation.stale.map((source) => (
          <li key={source.id}>
            {source.label}：最新是 {source.lastDate || "（沒有資料）"}，超過 {source.limitDays} 天
          </li>
        ))}
      </ul>
    </div>
  );
}

function ZoneLegend() {
  return (
    <div className="rounded border border-dashed border-slate-300 p-4 text-sm leading-6 text-slate-600">
      <p className="font-semibold text-slate-800">燈號怎麼用</p>
      <ul className="mt-2 space-y-1">
        <li>
          <ZoneDot zone="cheap" /> 便宜：可以考慮分批買進。
        </li>
        <li>
          <ZoneDot zone="normal" /> 正常：照原本的節奏定期投入。
        </li>
        <li>
          <ZoneDot zone="pricey" /> 偏貴：照常投入，但不要額外加碼。
        </li>
        <li>
          <ZoneDot zone="extreme" /> 離譜：新資金先放到比較便宜的市場，已持有的不用急著賣。
        </li>
        <li>
          <span
            aria-hidden="true"
            className="mr-1 inline-block h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: INSUFFICIENT_HISTORY_COLOR }}
          />
          {INSUFFICIENT_HISTORY_LABEL}：還不能判斷貴不貴，照原本的節奏定期投入。
        </li>
      </ul>
    </div>
  );
}

function ZoneDot({ zone }: { zone: Zone }) {
  return (
    <span
      aria-hidden="true"
      className="mr-1 inline-block h-2.5 w-2.5 rounded-full"
      style={{ backgroundColor: ZONE_COLOR[zone] }}
    />
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-xl font-semibold text-slate-950">{value}</dd>
      {note ? <dd className="text-xs text-slate-500">{note}</dd> : null}
    </div>
  );
}

function Panel({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="text-base font-semibold text-slate-950">{title}</h2>
      {note ? <p className="mt-1 text-xs leading-5 text-slate-500">{note}</p> : null}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Explanation({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded border border-slate-200 bg-white p-4 text-sm leading-6 text-slate-700 shadow-sm">
      <h3 className="font-semibold text-slate-950">{title}</h3>
      <p className="mt-2">{children}</p>
    </div>
  );
}

function buildCapeChart(data: ValuationData): EChartsOption {
  const values = data.cape.map((row) => row.cape);
  const bounds: { share: number; zone: Zone }[] = [
    { share: PERCENTILE_ZONE_BOUNDS.cheap, zone: "cheap" },
    { share: PERCENTILE_ZONE_BOUNDS.normal, zone: "pricey" },
    { share: PERCENTILE_ZONE_BOUNDS.pricey, zone: "extreme" },
  ];
  return {
    animation: false,
    grid: { left: 48, right: 72, top: 16, bottom: 32 },
    tooltip: { trigger: "axis", valueFormatter: (value) => Number(value).toFixed(1) },
    xAxis: { type: "time" },
    yAxis: { type: "value", name: "CAPE", nameGap: 12 },
    series: [
      {
        type: "line",
        name: "CAPE",
        showSymbol: false,
        lineStyle: { width: 1.5, color: "#0f766e" },
        itemStyle: { color: "#0f766e" },
        data: data.cape.map((row) => [row.date, row.cape]),
        markLine: values.length
          ? {
              symbol: "none",
              silent: true,
              data: bounds.map(({ share, zone }) => ({
                yAxis: valueAtPercentile(values, share),
                lineStyle: { type: "dashed", color: ZONE_COLOR[zone] },
                label: {
                  formatter: `${Math.round(share * 100)}%：${valueAtPercentile(values, share).toFixed(1)}`,
                  color: ZONE_COLOR[zone],
                },
              })),
            }
          : undefined,
      },
    ],
  };
}

function buildExcessCapeYieldChart(data: ValuationData): EChartsOption {
  const rows = data.cape.filter((row) => row.excessCapeYield !== null);
  return {
    animation: false,
    grid: { left: 48, right: 24, top: 16, bottom: 32 },
    tooltip: {
      trigger: "axis",
      valueFormatter: (value) => `${Number(value).toFixed(1)}%`,
    },
    xAxis: { type: "time" },
    yAxis: { type: "value", axisLabel: { formatter: "{value}%" } },
    series: [
      {
        type: "line",
        name: "超額 CAPE 殖利率",
        showSymbol: false,
        lineStyle: { width: 1.5, color: "#7c3aed" },
        itemStyle: { color: "#7c3aed" },
        data: rows.map((row) => [row.date, (row.excessCapeYield ?? 0) * 100]),
        markLine: {
          symbol: "none",
          silent: true,
          data: [{ yAxis: 0, lineStyle: { color: "#94a3b8" }, label: { show: false } }],
        },
      },
    ],
  };
}

function buildYieldComparisonChart(evaluation: ValuationEvaluation): EChartsOption {
  const markets = evaluation.markets;
  return {
    animation: false,
    grid: { left: 48, right: 24, top: 40, bottom: 48 },
    legend: { top: 0 },
    tooltip: {
      trigger: "axis",
      valueFormatter: (value) => (value === null ? "—" : `${Number(value).toFixed(2)}%`),
    },
    xAxis: {
      type: "category",
      data: markets.map((status) => `${status.market.name}\n${status.market.ticker}`),
      axisLabel: { interval: 0, fontSize: 11 },
    },
    yAxis: { type: "value", axisLabel: { formatter: "{value}%" } },
    series: [
      {
        type: "bar",
        name: "股票報酬率（1 ÷ 本益比）",
        itemStyle: { color: "#0f766e" },
        data: markets.map((status) => roundOrNull(status.earningsYieldPercent)),
      },
      {
        type: "bar",
        name: "10 年公債殖利率",
        itemStyle: { color: "#94a3b8" },
        data: markets.map((status) => roundOrNull(status.bond?.yieldPercent ?? null)),
      },
    ],
  };
}

function buildPeHistoryChart(evaluation: ValuationEvaluation): EChartsOption {
  return {
    animation: false,
    grid: { left: 40, right: 24, top: 40, bottom: 32 },
    legend: { top: 0 },
    tooltip: { trigger: "axis", valueFormatter: (value) => Number(value).toFixed(1) },
    xAxis: { type: "time" },
    yAxis: { type: "value", scale: true },
    series: evaluation.markets.map((status, index) => ({
      type: "line" as const,
      name: status.market.ticker,
      showSymbol: true,
      symbolSize: 6,
      lineStyle: { width: 1.5, color: MARKET_COLORS[index % MARKET_COLORS.length] },
      itemStyle: { color: MARKET_COLORS[index % MARKET_COLORS.length] },
      data: status.peHistory.map((row) => [row.date, row.pe]),
    })),
  };
}

function roundOrNull(value: number | null): number | null {
  return value === null ? null : Math.round(value * 100) / 100;
}

function formatPercent(value: number | null): string {
  return value === null ? "—" : `${value.toFixed(1)}%`;
}

function formatPoints(value: number | null): string {
  return value === null ? "—" : `${Math.abs(value).toFixed(1)} 個百分點`;
}

function formatShare(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function formatYears(years: number): string {
  return years < 1 ? "不到 1 年" : `${Math.floor(years)} 年`;
}
