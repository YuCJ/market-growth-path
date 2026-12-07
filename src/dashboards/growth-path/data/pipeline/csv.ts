import { toCsv } from "../../../../shared/csv.ts";

export function sourceRowsToCsv(
  rows: {
    date: string;
    provider: string;
    symbol: string;
    open: number;
    high: number;
    low: number;
    close: number;
    adjusted_close: number;
    volume: number;
    dividend_amount: number;
  }[],
): string {
  return toCsv(rows, [
    "date",
    "provider",
    "symbol",
    "open",
    "high",
    "low",
    "close",
    "adjusted_close",
    "volume",
    "dividend_amount",
  ]);
}

export function canonicalRowsToCsv(
  rows: {
    date: string;
    total_return_index: number;
    source_value: number;
    provider: string;
    symbol: string;
    source_field: string;
  }[],
): string {
  return toCsv(rows, [
    "date",
    "total_return_index",
    "source_value",
    "provider",
    "symbol",
    "source_field",
  ]);
}
