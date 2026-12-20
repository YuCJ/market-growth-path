export type MarketId = "us" | "developed-ex-us" | "uk" | "japan" | "canada";

export type BondCountry = "us" | "uk" | "japan" | "canada";

export type MarketDefinition = {
  id: MarketId;
  name: string;
  /** The ETF whose iShares page supplies the P/E. */
  ticker: string;
  /** The ETF the user actually holds or would buy, when it differs from `ticker`. */
  holdingTicker: string;
  isharesProductId: string;
  /** iShares rejects product URLs that leave out this slug. */
  isharesSlug: string;
  bondCountry: BondCountry | null;
  /**
   * Energy, mining and banks dominate these indexes, so a low P/E can mean the
   * market expects today's commodity-driven profits to fall, not a bargain.
   */
  commodityHeavy: boolean;
};

export const MARKETS: readonly MarketDefinition[] = [
  {
    id: "us",
    name: "美國",
    ticker: "IVV",
    holdingTicker: "VTI / VOO",
    isharesProductId: "239726",
    isharesSlug: "ishares-core-sp-500-etf",
    bondCountry: "us",
    commodityHeavy: false,
  },
  {
    id: "developed-ex-us",
    name: "已開發市場（不含美國）",
    ticker: "IDEV",
    holdingTicker: "VEA",
    isharesProductId: "286762",
    isharesSlug: "ishares-core-msci-international-developed-markets-etf",
    bondCountry: null,
    commodityHeavy: false,
  },
  {
    id: "uk",
    name: "英國",
    ticker: "EWU",
    holdingTicker: "EWU",
    isharesProductId: "239690",
    isharesSlug: "ishares-msci-united-kingdom-etf",
    bondCountry: "uk",
    commodityHeavy: true,
  },
  {
    id: "japan",
    name: "日本",
    ticker: "EWJ",
    holdingTicker: "EWJ",
    isharesProductId: "239665",
    isharesSlug: "ishares-msci-japan-etf",
    bondCountry: "japan",
    commodityHeavy: false,
  },
  {
    id: "canada",
    name: "加拿大",
    ticker: "EWC",
    holdingTicker: "EWC",
    isharesProductId: "239615",
    isharesSlug: "ishares-msci-canada-etf",
    bondCountry: "canada",
    commodityHeavy: true,
  },
];

/**
 * OECD long-term government bond yields (monthly averages, percent) on FRED.
 * OECD publishes a month's average weeks after the month ends; where FRED
 * also has a daily series (`dailySeriesId`), the months OECD has not
 * published yet are filled with an average of the daily yields so far, and
 * replaced once OECD publishes them.
 */
export const BOND_SERIES: Record<
  BondCountry,
  { seriesId: string; dailySeriesId?: string; name: string }
> = {
  // DGS10 is the Treasury 10-year yield the OECD monthly series is averaged from.
  us: { seriesId: "IRLTLT01USM156N", dailySeriesId: "DGS10", name: "美國 10 年公債" },
  uk: { seriesId: "IRLTLT01GBM156N", name: "英國 10 年公債" },
  japan: { seriesId: "IRLTLT01JPM156N", name: "日本 10 年公債" },
  canada: { seriesId: "IRLTLT01CAM156N", name: "加拿大 10 年公債" },
};

export function isharesProductUrl(market: MarketDefinition): string {
  return `https://www.ishares.com/us/products/${market.isharesProductId}/${market.isharesSlug}`;
}
