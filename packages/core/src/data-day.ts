// Single source of truth for "last day Search Console has real data", shared by the importer and
// the fixture dump. A lone site can carry a trailing partial day (one tiny site had 2 rows for
// 2026-11-18 while 17 others stopped on the 17th), so the day must be reported by at least half
// as many sites as the busiest of the last week.
export function lastDataDay(perDay: { date: string; sites: number }[]): string {
  const dates = perDay.filter((d) => d.sites > 0).sort((a, b) => b.date.localeCompare(a.date));
  const newest = dates[0];
  if (!newest) throw new Error('No Search Console rows: cannot derive the last data day.');
  const weekAgo = new Date(Date.parse(`${newest.date}T00:00:00Z`) - 7 * 864e5)
    .toISOString()
    .slice(0, 10);
  const busiest = Math.max(...dates.filter((d) => d.date > weekAgo).map((d) => d.sites));
  return (dates.find((d) => d.sites * 2 >= busiest) ?? newest).date;
}
