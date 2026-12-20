# Valuation Data Notes for Agents

`scripts/valuation/fetchValuationData.ts` writes everything here; run it with `npm run data:valuation:fetch`. It also rebuilds `canonical/` from `sources/`, so fix a bad snapshot and rerun instead of editing canonical files by hand.

- `sources/ishares/pe/<date>.<kind>.csv`: one row per ETF (IVV, IDEV, EWU, EWJ, EWC) with the P/E and P/B shown on its iShares product page. iShares publishes only the current value, so these weekly files are the only P/E history there is.
- `sources/ishares/pe/<date>.wayback.csv`: the P/E and P/B history before weekly fetching began, read once from the Wayback Machine's copies of the same iShares pages by `npm run data:valuation:backfill`. It skips pages from before 2015, when iShares still used trailing 12-month earnings with P/E capped at 60. `sources/ishares/pe-wayback-captures/<date>.wayback.csv` lists the archived capture each row came from. Rerunning reads captures cached in `.cache/wayback/` and writes a new dated file instead of changing this one.
- `sources/fred/<series>/<date>.<kind>.csv`: the full monthly history of an OECD 10-year government bond yield from FRED (fetched through the FRED API, which needs `FRED_API_KEY`). A new file is written only when the content changed.
- `sources/fred/DGS10/<date>.<kind>.csv`: the last six months of the daily US Treasury 10-year yield from FRED, used only for the months OECD has not published yet. A new file is written only when the content changed.
- `sources/shiller/cape/<date>.<kind>.csv`: the full monthly US CAPE and Excess CAPE Yield from Robert Shiller's `ie_data.xls`. A new file is written only when the content changed.
- `canonical/market-pe.v1.csv`: every P/E snapshot merged, one row per ticker and as-of date.
- `canonical/bond-yield-10y-monthly.v1.csv`: the latest FRED snapshot of each country. For the US, months after the last OECD month are added as provisional averages of the DGS10 daily yields so far; those rows have `series_id` `DGS10` and a `through_date` (the last day included), and are replaced by the OECD value once it is published.
- `canonical/us-cape-monthly.v1.csv`: the latest Shiller snapshot.
- `alert-state.json`: what the last Telegram alert run already reported. Deleting it makes the next run send a full status summary again.

`<kind>` is `automated` for the weekly GitHub Actions run (dated by the Monday of the UTC week), `manual` for local runs (dated by the run day), and `wayback` for the backfill (dated by the run day).

iShares computes P/E as each holding's price divided by its latest fiscal-year EPS, excluding negative P/Es. Its numbers differ from S&P, MSCI or Siblis figures for the same market, so never mix another provider's P/E into `market-pe.v1.csv`.
