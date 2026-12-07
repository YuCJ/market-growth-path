# Valuation Data Notes for Agents

`scripts/valuation/fetchValuationData.ts` writes everything here; run it with `npm run data:valuation:fetch`. It also rebuilds `canonical/` from `sources/`, so fix a bad snapshot and rerun instead of editing canonical files by hand.

- `sources/ishares/pe/<date>.<kind>.csv`: one row per ETF (IVV, IDEV, EWU, EWJ, EWC) with the P/E and P/B shown on its iShares product page. iShares publishes only the current value, so these weekly files are the only P/E history there is.
- `sources/fred/<series>/<date>.<kind>.csv`: the full monthly history of an OECD 10-year government bond yield from FRED. A new file is written only when the content changed.
- `sources/shiller/cape/<date>.<kind>.csv`: the full monthly US CAPE and Excess CAPE Yield from Robert Shiller's `ie_data.xls`. A new file is written only when the content changed.
- `canonical/market-pe.v1.csv`: every P/E snapshot merged, one row per ticker and as-of date.
- `canonical/bond-yield-10y-monthly.v1.csv`: the latest FRED snapshot of each country.
- `canonical/us-cape-monthly.v1.csv`: the latest Shiller snapshot.
- `alert-state.json`: what the last Telegram alert run already reported. Deleting it makes the next run send a full status summary again.

`<kind>` is `automated` for the weekly GitHub Actions run (dated by the Monday of the UTC week) and `manual` for local runs (dated by the run day).

iShares computes P/E as each holding's price divided by its latest fiscal-year EPS, excluding negative P/Es. Its numbers differ from S&P, MSCI or Siblis figures for the same market, so never mix another provider's P/E into `market-pe.v1.csv`.
