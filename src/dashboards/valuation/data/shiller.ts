export type CapeRow = {
  /** First day of the month, ISO. */
  date: string;
  cape: number;
  /** Shiller's Excess CAPE Yield: 1/CAPE minus the real 10-year bond yield, as a fraction. */
  excessCapeYield: number | null;
};

const DATE_COLUMN = 0;
const CAPE_COLUMN = 12;
const EXCESS_CAPE_YIELD_COLUMN = 16;

/**
 * Reads rows of the "Data" sheet in Shiller's ie_data.xls. Dates are written
 * as year.month numbers where 2026.1 means October and 2026.01 means January.
 */
export function parseShillerDataRows(rows: readonly unknown[][]): CapeRow[] {
  const header = rows.find((row) => row[DATE_COLUMN] === "Date");
  if (!header || header[CAPE_COLUMN] !== "CAPE") {
    throw new Error("Shiller sheet layout changed: CAPE is no longer in column M.");
  }

  const result: CapeRow[] = [];
  for (const row of rows) {
    const rawDate = row[DATE_COLUMN];
    const cape = row[CAPE_COLUMN];
    if (typeof rawDate !== "number" || typeof cape !== "number" || !Number.isFinite(cape)) {
      continue;
    }
    const ecy = row[EXCESS_CAPE_YIELD_COLUMN];
    result.push({
      date: shillerDateToIso(rawDate),
      cape,
      excessCapeYield: typeof ecy === "number" && Number.isFinite(ecy) ? ecy : null,
    });
  }
  if (result.length < 1000) {
    throw new Error(`Expected the full CAPE history, but parsed only ${result.length} months.`);
  }
  return result;
}

export function shillerDateToIso(value: number): string {
  const year = Math.floor(value);
  const month = Math.round((value - year) * 100);
  if (month < 1 || month > 12) {
    throw new Error(`Invalid Shiller date: ${value}`);
  }
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

/** The download URL changes with every update, so it is read from the home page. */
export function findShillerWorkbookUrl(homeHtml: string): string {
  const match = /href="([^"]*\/ie_data\.xls[^"]*)"/i.exec(homeHtml);
  if (!match) {
    throw new Error("Could not find the ie_data.xls link on shillerdata.com.");
  }
  const href = match[1].replaceAll("&amp;", "&");
  return href.startsWith("//") ? `https:${href}` : new URL(href, "https://shillerdata.com/").href;
}
