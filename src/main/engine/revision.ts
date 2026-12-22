import { createEmptyCard, fsrs, type Card } from 'ts-fsrs'
import { DAY_MS } from '../../shared/dates'
import type { Grade } from '../../shared/types'
import type { CardRow } from '../db'

const scheduler = fsrs({ enable_short_term: false, enable_fuzz: false, request_retention: 0.9, maximum_interval: 90 })

function startOfDay(t: number | Date): number {
  return new Date(t).setHours(0, 0, 0, 0)
}

/** Next revision after grading a problem. Due dates sit at the start of the day, so a card is due all day. */
export function schedule(key: string, prev: CardRow | null, grade: Grade, now = Date.now()): CardRow {
  const card = prev ? (JSON.parse(prev.card) as Card) : createEmptyCard(new Date(now))
  const next = scheduler.next(card, new Date(now), grade).card
  return { key, due: startOfDay(next.due), card: JSON.stringify(next) }
}

/** Carries over a card from the old app's fixed 1/3/7/14/30/60-day ladder. */
export function cardFromLadder(key: string, dueAt: number, intervalDays: number, reps: number): CardRow {
  const card: Card = {
    ...createEmptyCard(new Date(dueAt)),
    stability: Math.max(0.5, intervalDays),
    difficulty: 5,
    scheduled_days: intervalDays,
    reps: Math.max(1, reps),
    state: 2,
    last_review: new Date(dueAt - intervalDays * DAY_MS)
  }
  return { key, due: startOfDay(dueAt), card: JSON.stringify(card) }
}
