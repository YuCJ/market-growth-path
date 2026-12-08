import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { toCsv } from "../../src/shared/csv.ts";
import { peRowsToCsv, type PeRow } from "../../src/dashboards/valuation/data/canonical.ts";
import { parseArchivedISharesFundamentals } from "../../src/dashboards/valuation/data/ishares.ts";
import { MARKETS, isharesProductUrl } from "../../src/dashboards/valuation/markets.ts";
import { rebuildCanonical } from "./fetchValuationData.ts";

/**
 * One-off backfill of the P/E and P/B history that iShares does not publish,
 * read from the Wayback Machine's copies of each product page. Writes
 * `sources/ishares/pe/<today>.wayback.csv`, a list of the captures each row
 * came from, and rebuilds the canonical files.
 */

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const dataDir = resolve(repoRoot, "data", "valuation");
const cacheDir = resolve(repoRoot, ".cache", "wayback");

/** Captures to try within a month before giving up on it; some are cut off at 1 MB. */
const CAPTURES_PER_MONTH = 3;
/** Pause between requests to web.archive.org, which throttles fast clients. */
const REQUEST_GAP_MS = 1_500;

type Capture = { timestamp: string; url: string };

async function main(): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const rows: PeRow[] = [];
  const provenance: { ticker: string; as_of_date: string; capture: string }[] = [];

  // One sequential, paced request stream per ETF, run side by side.
  await Promise.all(MARKETS.map(async (market) => {
    const productUrl = isharesProductUrl(market);
    const byMonth = groupByMonth(await listCaptures(productUrl));
    const seen = new Set<string>();
    let rejectedOldMethod = 0;
    const emptyMonths: string[] = [];

    for (const [month, captures] of byMonth) {
      let parsed = false;
      for (const capture of captures.slice(0, CAPTURES_PER_MONTH)) {
        const html = await fetchCapture(market.ticker, capture);
        if (html === null) {
          continue;
        }
        let fundamentals;
        try {
          fundamentals = parseArchivedISharesFundamentals(html);
        } catch (error) {
          if ((error as Error).message.includes("12-month")) {
            rejectedOldMethod += 1;
            parsed = true; // The page is fine; its method is not. Other captures will match.
            break;
          }
          continue;
        }
        parsed = true;
        if (!seen.has(fundamentals.asOfDate)) {
          seen.add(fundamentals.asOfDate);
          rows.push({
            date: fundamentals.asOfDate,
            market: market.id,
            ticker: market.ticker,
            pe: fundamentals.pe,
            pb: fundamentals.pb,
          });
          provenance.push({
            ticker: market.ticker,
            as_of_date: fundamentals.asOfDate,
            capture: archiveUrl(capture),
          });
        }
        break;
      }
      if (!parsed) {
        emptyMonths.push(month);
      }
    }

    console.log(
      `${market.ticker}: ${seen.size} values from ${byMonth.size} archived months; ` +
        `${rejectedOldMethod} months on the pre-2015 method; ` +
        `no readable capture in ${emptyMonths.length ? emptyMonths.join(" ") : "none"}`,
    );
  }));

  rows.sort((a, b) => a.ticker.localeCompare(b.ticker) || a.date.localeCompare(b.date));
  provenance.sort((a, b) => a.ticker.localeCompare(b.ticker) || a.as_of_date.localeCompare(b.as_of_date));

  const peDir = resolve(dataDir, "sources", "ishares", "pe");
  const capturesDir = resolve(dataDir, "sources", "ishares", "pe-wayback-captures");
  await mkdir(capturesDir, { recursive: true });
  await writeFile(resolve(peDir, `${today}.wayback.csv`), peRowsToCsv(rows), "utf8");
  await writeFile(
    resolve(capturesDir, `${today}.wayback.csv`),
    toCsv(provenance, ["ticker", "as_of_date", "capture"]),
    "utf8",
  );
  console.log(`Wrote ${rows.length} rows.`);
  await rebuildCanonical();
}

async function listCaptures(productUrl: string): Promise<Capture[]> {
  const query = new URL("https://web.archive.org/cdx/search/cdx");
  query.searchParams.set("url", productUrl.replace(/^https:\/\//, ""));
  query.searchParams.set("output", "json");
  query.searchParams.set("fl", "timestamp,original");
  query.searchParams.set("filter", "statuscode:200");
  const response = await fetchWithRetry(query.toString());
  const [, ...records] = (await response.json()) as string[][];
  return records.map(([timestamp, url]) => ({ timestamp, url }));
}

function groupByMonth(captures: Capture[]): Map<string, Capture[]> {
  const byMonth = new Map<string, Capture[]>();
  for (const capture of captures) {
    const month = capture.timestamp.slice(0, 6);
    byMonth.set(month, [...(byMonth.get(month) ?? []), capture]);
  }
  return byMonth;
}

function archiveUrl(capture: Capture): string {
  // `id_` asks for the page as captured, without the Wayback toolbar or rewritten links.
  return `https://web.archive.org/web/${capture.timestamp}id_/${capture.url}`;
}

/** The capture's HTML, from the local cache when fetched before; null when it cannot be read. */
async function fetchCapture(ticker: string, capture: Capture): Promise<string | null> {
  const cachePath = resolve(cacheDir, ticker, `${capture.timestamp}.html`);
  try {
    return await readFile(cachePath, "utf8");
  } catch {
    // Not cached yet.
  }
  try {
    const response = await fetchWithRetry(archiveUrl(capture));
    let bytes = Buffer.from(await response.arrayBuffer());
    // Some captures were stored gzip-compressed and come back still compressed.
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
      bytes = gunzipSync(bytes);
    }
    const html = bytes.toString("utf8");
    await mkdir(dirname(cachePath), { recursive: true });
    await writeFile(cachePath, html, "utf8");
    return html;
  } catch (error) {
    console.warn(`Skipped ${archiveUrl(capture)}: ${(error as Error).message}`);
    return null;
  }
}

async function fetchWithRetry(url: string, attempts = 4): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    await new Promise((done) => setTimeout(done, REQUEST_GAP_MS * attempt));
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      return response;
    } catch (error) {
      lastError = error;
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
