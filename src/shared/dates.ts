export const DAY_MS = 86_400_000

/** Local calendar day as YYYY-MM-DD. */
export function dateKey(t: number | Date = Date.now()): string {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** The calendar day at a fixed offset from UTC, for platforms whose day doesn't follow the user's clock. */
export function dateKeyAtOffset(offsetMin: number, t = Date.now()): string {
  return new Date(t + offsetMin * 60_000).toISOString().slice(0, 10)
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function addDays(key: string, n: number): string {
  const d = parseDateKey(key)
  d.setDate(d.getDate() + n)
  return dateKey(d)
}

/** The Monday on or before a day. */
export function weekStart(key: string): string {
  return addDays(key, -((parseDateKey(key).getDay() + 6) % 7))
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseDateKey(b).getTime() - parseDateKey(a).getTime()) / DAY_MS)
}

/** Current and longest run of active days. An empty today doesn't break the current run yet. */
export function streaks(activeDays: Iterable<string>, today: string): { current: number; longest: number } {
  const set = new Set(activeDays)
  let current = 0
  for (let d = set.has(today) ? today : addDays(today, -1); set.has(d); d = addDays(d, -1)) current++
  let longest = 0
  for (const day of set) {
    if (set.has(addDays(day, -1))) continue
    let len = 1
    while (set.has(addDays(day, len))) len++
    longest = Math.max(longest, len)
  }
  return { current, longest }
}
