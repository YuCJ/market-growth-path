import bondCsv from "../../../../data/valuation/canonical/bond-yield-10y-monthly.v1.csv?raw";
import peCsv from "../../../../data/valuation/canonical/market-pe.v1.csv?raw";
import capeCsv from "../../../../data/valuation/canonical/us-cape-monthly.v1.csv?raw";
import {
  parseBondCsv,
  parseCapeCsv,
  parsePeCsv,
  type ValuationData,
} from "./canonical.ts";

export function loadValuationData(): ValuationData {
  return {
    pe: parsePeCsv(peCsv),
    bonds: parseBondCsv(bondCsv),
    cape: parseCapeCsv(capeCsv),
  };
}
