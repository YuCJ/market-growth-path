export type ISharesFundamentals = {
  pe: number;
  pb: number | null;
  /** ISO date the P/E was measured on, as iShares reports it. */
  asOfDate: string;
};

/**
 * iShares product pages embed their data points as HTML-escaped JSON, e.g.
 * `"priceEarnings":{..."asOfDate":20261204,..."formattedValue":"20.56",...}`.
 */
export function parseISharesFundamentals(html: string): ISharesFundamentals {
  const text = html.replaceAll("&quot;", '"');
  const pe = findDataPoint(text, "priceEarnings");
  if (!pe) {
    throw new Error("Could not find a dated priceEarnings data point on the iShares page.");
  }
  const pb = findDataPoint(text, "priceBook");
  return { pe: pe.value, pb: pb?.value ?? null, asOfDate: pe.asOfDate };
}

/**
 * Reads an iShares product page as archived by the Wayback Machine, from any
 * layout the page has used since 2014:
 * - 2014–2016: `<tr class="visible-data priceEarnings">` table rows
 * - 2017–2023: `<div class="... col-priceEarnings">` with `<span>` children
 * - 2024 on: `<div class="product-data-item col-priceEarnings">` with `<div>` children
 * - today: the escaped JSON that `parseISharesFundamentals` reads
 *
 * Before 2015 iShares divided by trailing 12-month earnings and capped P/E at
 * 60; since then it uses the latest fiscal year's earnings. Pages that still
 * describe the old method are rejected so the two methods never share a
 * history.
 */
export function parseArchivedISharesFundamentals(html: string): ISharesFundamentals {
  const pe = findHtmlDataPoint(html, "priceEarnings");
  if (pe) {
    if (/12 months/i.test(pe.description)) {
      throw new Error("Page uses the pre-2015 trailing 12-month P/E method.");
    }
    const pb = findHtmlDataPoint(html, "priceBook");
    return { pe: pe.value, pb: pb?.value ?? null, asOfDate: pe.asOfDate };
  }
  return parseISharesFundamentals(html);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function findHtmlDataPoint(
  html: string,
  name: string,
): { value: number; asOfDate: string; description: string } | null {
  const start = new RegExp(`class="[^"]*(?:visible-data |col-)${name}\\b[^"]*"`).exec(html);
  if (!start) {
    return null;
  }
  const rest = html.slice(start.index + start[0].length);
  const next = rest.search(/class="[^"]*(?:visible-data |\bcol-)/);
  const block = next < 0 ? rest.slice(0, 4000) : rest.slice(0, next);

  const asOf = /class="as-of-date">\s*as of ([^<]+?)\s*</.exec(block)?.[1];
  const raw = /class="data">\s*([^<]*?)\s*</.exec(block)?.[1];
  const value = raw === undefined ? NaN : Number(raw.replaceAll(",", ""));
  const asOfDate = asOf ? parseDisplayDate(asOf) : null;
  if (!asOfDate || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return { value, asOfDate, description: /title="([^"]*)"/.exec(block)?.[1] ?? "" };
}

/** "31-Mar-2014" or "Apr 05, 2018" → "2014-03-31" / "2018-04-05". */
function parseDisplayDate(text: string): string | null {
  const dayFirst = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(text);
  const monthFirst = /^([A-Za-z]{3}) (\d{1,2}), (\d{4})$/.exec(text);
  const [day, month, year] = dayFirst
    ? [dayFirst[1], dayFirst[2], dayFirst[3]]
    : monthFirst
      ? [monthFirst[2], monthFirst[1], monthFirst[3]]
      : [];
  const monthIndex = month ? MONTHS.indexOf(month.toLowerCase()) : -1;
  if (!day || monthIndex < 0) {
    return null;
  }
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${day.padStart(2, "0")}`;
}

function findDataPoint(
  text: string,
  name: string,
): { value: number; asOfDate: string } | null {
  const pattern = new RegExp(`"${name}":\\{([^{}]*)\\}`, "g");
  for (const match of text.matchAll(pattern)) {
    const body = match[1];
    const asOf = /"asOfDate":(\d{8})/.exec(body)?.[1];
    const formatted = /"formattedValue":"([^"]*)"/.exec(body)?.[1];
    if (!asOf || formatted === undefined) {
      continue;
    }
    const value = Number(formatted.replaceAll(",", ""));
    if (!Number.isFinite(value) || value <= 0) {
      continue;
    }
    return {
      value,
      asOfDate: `${asOf.slice(0, 4)}-${asOf.slice(4, 6)}-${asOf.slice(6, 8)}`,
    };
  }
  return null;
}
