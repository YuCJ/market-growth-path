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
