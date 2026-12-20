import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as XLSX from "xlsx";
import {
  bondRowsToCsv,
  capeRowsToCsv,
  dailyYieldsToCsv,
  mergePeRows,
  parseBondCsv,
  parseCapeCsv,
  parseDailyYieldsCsv,
  parsePeCsv,
  peRowsToCsv,
  type BondRow,
  type PeRow,
} from "../../src/dashboards/valuation/data/canonical.ts";
import { parseFredObservationsJson, provisionalMonthlyAverages } from "../../src/dashboards/valuation/data/fred.ts";
import { parseISharesFundamentals } from "../../src/dashboards/valuation/data/ishares.ts";
import {
  findShillerWorkbookUrl,
  parseShillerDataRows,
} from "../../src/dashboards/valuation/data/shiller.ts";
import {
  BOND_SERIES,
  MARKETS,
  isharesProductUrl,
  type BondCountry,
} from "../../src/dashboards/valuation/markets.ts";
import { getRequiredEnv, loadDotEnv } from "../shared/env.ts";
import { getUtcIsoWeekStartDate } from "../shared/snapshotDate.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const dataDir = resolve(repoRoot, "data", "valuation");
const sourcesDir = resolve(dataDir, "sources");
const canonicalDir = resolve(dataDir, "canonical");
const peSnapshotDir = resolve(sourcesDir, "ishares", "pe");
const shillerSnapshotDir = resolve(sourcesDir, "shiller", "cape");

// iShares answers requests without a browser User-Agent with "Access Denied".
const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

async function main(): Promise<void> {
  await loadDotEnv(repoRoot);
  const snapshotKind = process.env.VALUATION_SNAPSHOT_KIND ?? "manual";
  const snapshotName =
    snapshotKind === "automated"
      ? `${getUtcIsoWeekStartDate(new Date())}.automated.csv`
      : `${new Date().toISOString().slice(0, 10)}.manual.csv`;

  const failures: string[] = [];
  const attempt = async (label: string, task: () => Promise<void>) => {
    try {
      await task();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failures.push(`${label}: ${message}`);
      console.error(`Failed ${label}: ${message}`);
    }
  };

  await attempt("iShares P/E", async () => {
    const rows: PeRow[] = [];
    const errors: string[] = [];
    for (const market of MARKETS) {
      try {
        const html = await fetchText(isharesProductUrl(market), {
          "User-Agent": BROWSER_USER_AGENT,
        });
        const fundamentals = parseISharesFundamentals(html);
        rows.push({
          date: fundamentals.asOfDate,
          market: market.id,
          ticker: market.ticker,
          pe: fundamentals.pe,
          pb: fundamentals.pb,
        });
        console.log(`${market.ticker} P/E ${fundamentals.pe} as of ${fundamentals.asOfDate}`);
      } catch (error) {
        errors.push(`${market.ticker} ${error instanceof Error ? error.message : error}`);
      }
    }
    if (rows.length > 0) {
      await writeSnapshot(peSnapshotDir, snapshotName, peRowsToCsv(rows));
    }
    if (errors.length > 0) {
      throw new Error(errors.join("; "));
    }
  });

  for (const [country, series] of Object.entries(BOND_SERIES)) {
    await attempt(`FRED ${series.seriesId}`, async () => {
      const json = await fetchText(fredObservationsUrl(series.seriesId));
      const rows: BondRow[] = parseFredObservationsJson(json).map((row) => ({
        date: row.date,
        country: country as BondCountry,
        seriesId: series.seriesId,
        yieldPercent: row.value,
      }));
      await writeSnapshotIfChanged(
        resolve(sourcesDir, "fred", series.seriesId),
        snapshotName,
        bondRowsToCsv(rows),
      );
    });

    const { dailySeriesId } = series;
    if (dailySeriesId) {
      await attempt(`FRED ${dailySeriesId}`, async () => {
        // Only the recent months are needed: OECD's monthly average lags by
        // one to three months, and older months come from OECD.
        const start = new Date();
        start.setUTCMonth(start.getUTCMonth() - 6, 1);
        const json = await fetchText(
          fredObservationsUrl(dailySeriesId, start.toISOString().slice(0, 10)),
        );
        await writeSnapshotIfChanged(
          resolve(sourcesDir, "fred", dailySeriesId),
          snapshotName,
          dailyYieldsToCsv(parseFredObservationsJson(json)),
        );
      });
    }
  }

  await attempt("Shiller CAPE", async () => {
    const home = await fetchText("https://shillerdata.com/");
    const workbookUrl = findShillerWorkbookUrl(home);
    const response = await fetchWithRetry(workbookUrl);
    const workbook = XLSX.read(new Uint8Array(await response.arrayBuffer()), {
      type: "array",
    });
    const sheet = workbook.Sheets.Data;
    if (!sheet) {
      throw new Error("ie_data.xls has no Data sheet.");
    }
    const rows = parseShillerDataRows(
      XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true }),
    );
    await writeSnapshotIfChanged(shillerSnapshotDir, snapshotName, capeRowsToCsv(rows));
  });

  await rebuildCanonical();

  if (failures.length > 0) {
    throw new Error(`Some sources failed:\n${failures.join("\n")}`);
  }
}

/** Rebuilds every canonical file from the snapshots on disk. */
export async function rebuildCanonical(): Promise<void> {
  await mkdir(canonicalDir, { recursive: true });

  const peSnapshots = await readSnapshots(peSnapshotDir);
  if (peSnapshots.length > 0) {
    await writeFile(
      resolve(canonicalDir, "market-pe.v1.csv"),
      peRowsToCsv(mergePeRows(peSnapshots.map(parsePeCsv))),
      "utf8",
    );
  }

  const bondRows: BondRow[] = [];
  for (const [country, series] of Object.entries(BOND_SERIES)) {
    const latest = (await readSnapshots(resolve(sourcesDir, "fred", series.seriesId))).at(-1);
    if (!latest) {
      continue;
    }
    const monthly = parseBondCsv(latest);
    bondRows.push(...monthly);
    const lastMonthly = monthly.at(-1);
    const latestDaily = series.dailySeriesId
      ? (await readSnapshots(resolve(sourcesDir, "fred", series.dailySeriesId))).at(-1)
      : undefined;
    if (series.dailySeriesId && latestDaily && lastMonthly) {
      for (const month of provisionalMonthlyAverages(
        parseDailyYieldsCsv(latestDaily),
        lastMonthly.date,
      )) {
        bondRows.push({
          date: month.date,
          country: country as BondCountry,
          seriesId: series.dailySeriesId,
          yieldPercent: month.value,
          throughDate: month.throughDate,
        });
      }
    }
  }
  if (bondRows.length > 0) {
    await writeFile(
      resolve(canonicalDir, "bond-yield-10y-monthly.v1.csv"),
      bondRowsToCsv(bondRows),
      "utf8",
    );
  }

  const latestCape = (await readSnapshots(shillerSnapshotDir)).at(-1);
  if (latestCape) {
    await writeFile(
      resolve(canonicalDir, "us-cape-monthly.v1.csv"),
      capeRowsToCsv(parseCapeCsv(latestCape)),
      "utf8",
    );
  }
}

async function writeSnapshot(dir: string, name: string, csv: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  await writeFile(resolve(dir, name), csv, "utf8");
  console.log(`Wrote ${resolve(dir, name)}`);
}

/**
 * FRED and Shiller return their whole history every time and change monthly,
 * so a weekly copy is kept only when the content differs from the last one.
 */
async function writeSnapshotIfChanged(dir: string, name: string, csv: string): Promise<void> {
  const latest = (await readSnapshots(dir)).at(-1);
  if (latest === csv) {
    console.log(`Unchanged, skipped ${resolve(dir, name)}`);
    return;
  }
  await writeSnapshot(dir, name, csv);
}

/** Snapshot contents in file-name order, which is date order. */
async function readSnapshots(dir: string): Promise<string[]> {
  let names: string[];
  try {
    names = (await readdir(dir)).filter((name) => name.endsWith(".csv")).sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }
  return Promise.all(names.map((name) => readFile(resolve(dir, name), "utf8")));
}

/**
 * The fredgraph.csv download link on fred.stlouisfed.org sits behind a bot
 * filter that answers scheduled jobs with HTTP 403; the API is the route FRED
 * offers for programs.
 */
function fredObservationsUrl(seriesId: string, observationStart?: string): string {
  const url = new URL("https://api.stlouisfed.org/fred/series/observations");
  url.searchParams.set("series_id", seriesId);
  url.searchParams.set("api_key", getRequiredEnv("FRED_API_KEY"));
  url.searchParams.set("file_type", "json");
  if (observationStart) {
    url.searchParams.set("observation_start", observationStart);
  }
  return url.href;
}

async function fetchText(url: string, headers: Record<string, string> = {}): Promise<string> {
  return (await fetchWithRetry(url, headers)).text();
}

async function fetchWithRetry(
  url: string,
  headers: Record<string, string> = {},
  attempts = 3,
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} from ${new URL(url).host}`);
      }
      return response;
    } catch (error) {
      lastError = error;
      if (attempt < attempts) {
        await new Promise((done) => setTimeout(done, attempt * 2_000));
      }
    }
  }
  throw lastError;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
