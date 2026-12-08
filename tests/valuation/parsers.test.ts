import { describe, expect, it } from "vitest";
import { mergePeRows, parsePeCsv, peRowsToCsv } from "../../src/dashboards/valuation/data/canonical";
import { parseFredCsv } from "../../src/dashboards/valuation/data/fred";
import {
  parseArchivedISharesFundamentals,
  parseISharesFundamentals,
} from "../../src/dashboards/valuation/data/ishares";
import {
  findShillerWorkbookUrl,
  parseShillerDataRows,
  shillerDateToIso,
} from "../../src/dashboards/valuation/data/shiller";
import { peRow } from "./fixtures";

describe("iShares page parser", () => {
  it("reads the dated P/E and P/B from the escaped JSON", () => {
    const html =
      'x &quot;priceBook&quot;:{&quot;asOfDate&quot;:20261204,&quot;formattedValue&quot;:&quot;2.90&quot;}' +
      ' &quot;priceEarnings&quot;:{&quot;name&quot;:&quot;priceEarnings&quot;,&quot;asOfDate&quot;:20261204,&quot;formattedAsOfDate&quot;:&quot;Dec 04, 2026&quot;,&quot;formattedValue&quot;:&quot;20.56&quot;,&quot;label&quot;:&quot;P/E Ratio&quot;}';
    expect(parseISharesFundamentals(html)).toEqual({ pe: 20.56, pb: 2.9, asOfDate: "2026-12-04" });
  });

  it("skips copies of the data point that carry no date", () => {
    const html =
      '"priceEarnings":{"label":"P/E Ratio","formattedValue":"99.00"} "priceEarnings":{"asOfDate":20261204,"formattedValue":"18.38"}';
    expect(parseISharesFundamentals(html).pe).toBe(18.38);
  });

  it("fails loudly when the page no longer has the data point", () => {
    expect(() => parseISharesFundamentals("<html>Access Denied</html>")).toThrow(/priceEarnings/);
  });
});

describe("archived iShares page parser", () => {
  const fiscalYear =
    'title="Each holding&#39;s P/E is the latest closing price divided by the latest fiscal year&#39;s earnings per share."';

  it("reads the 2015–2016 table layout", () => {
    const html =
      `<tr class="visible-data priceEarnings"> <td class="caption"> P/E Ratio <a class="info-bubble" href="#" ${fiscalYear}>&nbsp;</a> <p class="as-of-date"> as of 05-Feb-2015 </p> </td> <td class="data"> 14.55 </td> </tr>` +
      ' <tr class="visible-data priceBook"> <td class="caption"> P/B Ratio <p class="as-of-date"> as of 05-Feb-2015 </p> </td> <td class="data"> 1.94 </td> </tr>';
    expect(parseArchivedISharesFundamentals(html)).toEqual({ pe: 14.55, pb: 1.94, asOfDate: "2015-02-05" });
  });

  it("reads the 2017–2023 span layout without taking the next item's value", () => {
    const html =
      '<div class="float-left in-right col-distributionYield "> <span class="as-of-date"> as of Feb 28, 2023 </span> <span class="data"> 21.03% </span> </div>' +
      `<div class="float-left in-right col-priceEarnings "> <span class="caption"> P/E Ratio <a ${fiscalYear}></a> <span class="as-of-date"> as of Mar 10, 2023 </span> </span> <span class="data"> 12.29 </span> </div>` +
      '<div class="float-left in-left col-priceBook "> <span class="caption"> P/B Ratio <span class="as-of-date"> as of Mar 10, 2023 </span> </span> <span class="data"> 1.77 </span> </div>';
    expect(parseArchivedISharesFundamentals(html)).toEqual({ pe: 12.29, pb: 1.77, asOfDate: "2023-03-10" });
  });

  it("reads the 2024–2026 div layout", () => {
    const html =
      '<div class="product-data-item col-priceEarnings "> <div class="caption"> P/E Ratio <button class="product-info-bubble "></button> <div class="as-of-date"> as of Jan 07, 2026 </div> </div> <div class="data"> 20.16 </div> </div>';
    expect(parseArchivedISharesFundamentals(html)).toEqual({ pe: 20.16, pb: null, asOfDate: "2026-01-07" });
  });

  it("rejects pages that still describe the pre-2015 trailing 12-month method", () => {
    const html =
      '<tr class="visible-data priceEarnings"> <td class="caption"> P/E Ratio <a title="Each holdings&#39; P/E is the latest closing price divided by the latest 12 months&#39; earnings per share."></a> <p class="as-of-date"> as of 31-Mar-2014 </p> </td> <td class="data"> 20.14 </td> </tr>';
    expect(() => parseArchivedISharesFundamentals(html)).toThrow(/12-month/);
  });

  it("falls back to today's escaped JSON, and fails on a page cut off before the data", () => {
    expect(
      parseArchivedISharesFundamentals('"priceEarnings":{"asOfDate":20261204,"formattedValue":"18.38"}').pe,
    ).toBe(18.38);
    expect(() => parseArchivedISharesFundamentals("<html><head>")).toThrow(/priceEarnings/);
  });
});

describe("FRED CSV parser", () => {
  it("reads observations and skips missing ones", () => {
    expect(
      parseFredCsv("observation_date,IRLTLT01GBM156N\n2026-08-01,4.9886\n2026-09-01,.\n2026-10-01,5.3393\n"),
    ).toEqual([
      { date: "2026-08-01", value: 4.9886 },
      { date: "2026-10-01", value: 5.3393 },
    ]);
  });

  it("rejects an unexpected response", () => {
    expect(() => parseFredCsv("<html></html>")).toThrow(/header/);
  });
});

describe("Shiller workbook", () => {
  it("reads year.month dates where .1 means October", () => {
    expect(shillerDateToIso(2026.1)).toBe("2026-10-01");
    expect(shillerDateToIso(2026.01)).toBe("2026-01-01");
    expect(shillerDateToIso(2026.12)).toBe("2026-12-01");
  });

  it("keeps months with a CAPE and checks the column layout", () => {
    const header = ["Date", "P", "D", "E", "CPI", "Fraction", "Rate GS10", "Price", "Dividend", "Price", "Earnings", "Earnings", "CAPE", null, "TR CAPE", null, "Yield"];
    const months = Array.from({ length: 1200 }, (_, index) => {
      const row: unknown[] = new Array(17).fill(null);
      row[0] = 1900 + Math.floor(index / 12) + ((index % 12) + 1) / 100;
      row[12] = index < 120 ? "NA" : 20;
      row[16] = 0.01;
      return row;
    });
    months.push([2026.11, 1, null, null, null, null, null, null, null, null, null, null, 38.4, null, null, null, 0.0105]);
    const rows = parseShillerDataRows([[], header, ...months]);
    expect(rows).toHaveLength(1081);
    expect(rows.at(-1)).toEqual({ date: "2026-11-01", cape: 38.4, excessCapeYield: 0.0105 });
    expect(() => parseShillerDataRows([["Date", "P"]])).toThrow(/layout/);
  });

  it("finds the current download link on the home page", () => {
    expect(
      findShillerWorkbookUrl('<a href="//img1.wsimg.com/blobby/go/abc/downloads/def/ie_data.xls?ver=1">'),
    ).toBe("https://img1.wsimg.com/blobby/go/abc/downloads/def/ie_data.xls?ver=1");
  });
});

describe("P/E snapshots", () => {
  it("round-trips through CSV and keeps the later snapshot for the same date", () => {
    const first = [peRow("uk", "2026-12-04", 18), peRow("japan", "2026-12-04", 18.7)];
    const second = [peRow("uk", "2026-12-04", 18.4), peRow("uk", "2026-12-11", 18.1)];
    expect(parsePeCsv(peRowsToCsv(first))).toEqual(first);
    expect(mergePeRows([first, second]).map((row) => [row.ticker, row.date, row.pe])).toEqual([
      ["EWJ", "2026-12-04", 18.7],
      ["EWU", "2026-12-04", 18.4],
      ["EWU", "2026-12-11", 18.1],
    ]);
  });
});
