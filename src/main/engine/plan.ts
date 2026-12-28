import { addDays, daysBetween, weekStart } from '../../shared/dates'
import type { GuideProblem, Settings } from '../../shared/types'

export interface Candidate {
  key: string
  reasons: string[]
}

export interface StudyPlan {
  remaining: number
  total: number
  daysLeft: number | null
  perDay: number
  /** Expected finish at the recent pace, or null when nothing was solved lately. */
  projected: string | null
  /** Unsolved problems per calendar week. The first entry is this week, and is empty once its list is done. */
  weeks: { start: string; problems: GuideProblem[] }[]
  /** Slugs chosen for this week, solved or not. */
  thisWeek: string[]
}

/**
 * Splits what is still unsolved over the days left. This week's list stays as saved in `thisWeek`;
 * without one it is chosen for the days left until Sunday. Later weeks are recomputed every time,
 * so missed days spread out instead of piling up as a backlog.
 */
export function studyPlan(
  track: GuideProblem[],
  solved: Set<string>,
  opts: { today: string; targetDate: string | null; defaultPerDay: number; recentPerDay: number; thisWeek?: string[] | null }
): StudyPlan {
  const open = track.filter((p) => !solved.has(`lc:${p.slug}`))
  const daysLeft = opts.targetDate ? Math.max(1, daysBetween(opts.today, opts.targetDate)) : null
  const perDay = daysLeft ? open.length / daysLeft : opts.defaultPerDay
  const perWeek = Math.max(1, Math.ceil(perDay * 7))
  const monday = weekStart(opts.today)
  const untilMonday = daysBetween(opts.today, addDays(monday, 7))
  const thisWeek = opts.thisWeek ?? open.slice(0, Math.ceil(perDay * untilMonday)).map((p) => p.slug)
  const chosen = new Set(thisWeek)
  const later = open.filter((p) => !chosen.has(p.slug))
  const weeks: StudyPlan['weeks'] = open.length ? [{ start: monday, problems: open.filter((p) => chosen.has(p.slug)) }] : []
  for (let i = 0; i < later.length; i += perWeek) {
    weeks.push({ start: addDays(monday, weeks.length * 7), problems: later.slice(i, i + perWeek) })
  }
  return {
    remaining: open.length,
    total: track.length,
    daysLeft,
    perDay: Math.round(perDay * 10) / 10,
    projected: opts.recentPerDay > 0 ? addDays(opts.today, Math.ceil(open.length / opts.recentPerDay)) : null,
    weeks,
    thisWeek
  }
}

const WEAK_HALF_LIFE_DAYS = 10

/** How often each topic went badly, from 0 to 1. Recent attempts count more. */
export function topicWeakness(attempts: { topic: string; failed: boolean; daysAgo: number }[]): Map<string, number> {
  const sums = new Map<string, { failed: number; total: number }>()
  for (const a of attempts) {
    const s = sums.get(a.topic) ?? { failed: 0, total: 0 }
    const weight = 0.5 ** (a.daysAgo / WEAK_HALF_LIFE_DAYS)
    s.total += weight
    if (a.failed) s.failed += weight
    sums.set(a.topic, s)
  }
  // The extra 1 keeps a single slip from marking a topic as entirely weak.
  return new Map([...sums].map(([topic, s]) => [topic, s.failed / (s.total + 1)]))
}

/**
 * Ranks unsolved sheet problems. `recent` holds what was already shown in the last few days,
 * `todayTopics` the topics of the other picks today.
 */
export function rankInterview(input: {
  track: GuideProblem[]
  solved: Set<string>
  thisWeek: Set<number>
  weakness: Map<string, number>
  todayTopics: Set<string>
  company: (p: GuideProblem) => string | null
  recent: Set<string>
}): Candidate[] {
  const open = input.track.filter((p) => !input.solved.has(`lc:${p.slug}`))
  const easiest = new Map<string, number>()
  for (const p of open) easiest.set(p.topic, Math.min(easiest.get(p.topic) ?? 9, p.level))
  return open
    .map((p, i) => {
      const reasons: string[] = []
      let score = p.priority * 2
      if (p.priority === 5) reasons.push('Must do')
      if (input.thisWeek.has(p.no)) {
        score += 6
        reasons.push('This week’s plan')
      }
      const weak = input.weakness.get(p.topic) ?? 0
      // One slip stays below the weekly plan's bonus; repeated failures beat it.
      score += weak * 10
      if (weak >= 0.25) reasons.push(`Shore up ${p.topic}`)
      // More than the weekly plan's bonus, because a week of the plan is often all one topic.
      if (input.todayTopics.has(p.topic)) score -= 8
      const company = input.company(p)
      if (company) {
        score += 3
        reasons.push(`Asked at ${company}`)
      }
      // Work up through a topic: hold harder problems back while easier ones are open.
      score -= (p.level - easiest.get(p.topic)!) * 5
      const key = `lc:${p.slug}`
      if (input.recent.has(key)) score -= 100
      return { key, reasons, score, i }
    })
    .sort((a, b) => b.score - a.score || a.i - b.i)
}

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/** The most one problem can move the level. */
const LEVEL_STEP = 20

/**
 * Elo-style level from practice: each problem is a match against its rating, oldest first.
 * It moves slowly, because a synced solve may have needed an editorial. A solve never lifts it above that problem's rating, so easy wins can't inflate it.
 */
export function practiceLevel(results: { rating: number; won: boolean }[], start: number): number {
  let level = start
  for (const { rating, won } of results) {
    const expected = 1 / (1 + 10 ** ((rating - level) / 400))
    if (!won) level -= LEVEL_STEP * expected
    else if (rating > level) level = Math.min(rating, level + LEVEL_STEP * (1 - expected))
  }
  return Math.round(level)
}

/** Unsolved problems around the user's level, in an order that changes with the seed. Weak topics tend to come first. */
export function rankRated(
  problems: { key: string; rating: number; topic?: string | null }[],
  level: number,
  exclude: Set<string>,
  seed: string,
  weakness: Map<string, number> = new Map()
): Candidate[] {
  for (const widen of [0, 150, 400, 1000, 5000]) {
    const hits = problems.filter((p) => !exclude.has(p.key) && p.rating >= level - 200 - widen && p.rating <= level + 100 + widen)
    if (hits.length >= 5 || (widen === 5000 && hits.length)) {
      return hits
        .map((p) => {
          const weak = (p.topic && weakness.get(p.topic)) || 0
          const reasons = [`Rated ${p.rating}`]
          if (weak >= 0.25) reasons.push(`Shore up ${p.topic}`)
          // Weighted shuffle: a weak topic is up to five times as likely, but other topics still come up.
          return { key: p.key, reasons, order: ((hash(seed + p.key) + 0.5) / 2 ** 32) ** (1 / (1 + weak * 4)) }
        })
        .sort((a, b) => b.order - a.order)
        .slice(0, 20)
    }
  }
  return []
}

/** Which kind of problem slot `i` of the day holds. With "both", interview problems go first. */
export function slotKind(focus: Settings['focus'], i: number): 'interview' | 'rated' {
  if (focus === 'interview') return 'interview'
  if (focus === 'competitive') return 'rated'
  return i % 2 === 0 ? 'interview' : 'rated'
}
