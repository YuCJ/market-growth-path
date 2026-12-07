/**
 * Automated snapshots are named after the Monday of the UTC week they were
 * fetched in, so a rerun in the same week overwrites instead of adding a file.
 */
export function getUtcIsoWeekStartDate(date: Date): string {
  const utcMidnight = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
  );
  const dayOfWeek = new Date(utcMidnight).getUTCDay();
  const daysSinceMonday = (dayOfWeek + 6) % 7;
  const monday = new Date(utcMidnight - daysSinceMonday * 24 * 60 * 60 * 1000);
  return monday.toISOString().slice(0, 10);
}
