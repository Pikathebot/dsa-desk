import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { trackProblems } from '../src/main/engine/guide'
import { practiceLevel, rankRated, slotKind, studyPlan, topicWeakness } from '../src/main/engine/plan'
import { addDays, dateKey, streaks } from '../src/shared/dates'
import { newService, newStore, problem, solve, stubFetch, theGuide } from './helpers'

const rated = Array.from({ length: 40 }, (_, i) => problem(`cf:${1000 + i}A`, { rating: 950 + i * 5 }))

function setup() {
  const store = newStore()
  store.cacheSet('cf-problemset', rated)
  return { store, service: newService(store) }
}

beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 21, 10) }))
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('rates topic weakness by failure rate, with recent attempts counting more', () => {
  const at = (topic: string, failed: boolean, daysAgo = 0) => ({ topic, failed, daysAgo })
  const w = topicWeakness([
    at('once', true),
    at('busy', true), ...Array.from({ length: 9 }, () => at('busy', false)),
    at('recovered', true, 20), at('recovered', false),
    at('slipping', false, 20), at('slipping', true)
  ])
  expect(w.get('once')).toBe(0.5)
  expect(w.get('busy')!).toBeLessThan(w.get('once')!)
  expect(w.get('recovered')!).toBeLessThan(w.get('slipping')!)
})

describe('daily picks', () => {
  it('gives as many picks as the goal, mixing both kinds', () => {
    const { picks } = setup().service.today()
    expect(picks.map((p) => p.kind)).toEqual(['interview', 'rated', 'interview'])
    expect(new Set(picks.map((p) => p.problem.key)).size).toBe(3)
  })

  it('mixes topics within a day', () => {
    const { store, service } = setup()
    store.setSettings({ focus: 'interview' })
    for (let day = 0; day < 5; day++) {
      vi.setSystemTime(new Date(2026, 11, 21 + day, 10))
      const { picks } = service.today()
      expect(new Set(picks.map((p) => p.problem.topic)).size).toBe(3)
      for (const p of picks) service.record(p.problem.key, 'solve', 3, 20)
    }
  })

  it('favours a topic after failures, and stops once it goes well', () => {
    const { store, service } = setup()
    store.setSettings({ focus: 'interview' })
    const topic = 'Binary Search'
    const attempt = (n: number, grade: 1 | 3) => {
      store.upsertProblem(problem(`lc:test-${n}`, { topic }))
      service.record(`lc:test-${n}`, 'solve', grade, 20)
    }
    const reasons = () => {
      store.clearOpenDaily(dateKey())
      return service.today().picks.flatMap((p) => p.reasons)
    }
    expect(reasons()).not.toContain(`Shore up ${topic}`)
    for (let n = 0; n < 3; n++) attempt(n, 1)
    expect(reasons()).toContain(`Shore up ${topic}`)
    for (let n = 3; n < 15; n++) attempt(n, 3)
    expect(reasons()).not.toContain(`Shore up ${topic}`)
  })

  it('moves on when the first problem is solved, without changing the others', () => {
    const { service } = setup()
    const before = service.today().picks
    service.record(before[0].problem.key, 'solve', 3, 20)
    const after = service.today()
    expect(after.picks.map((p) => p.problem.key)).toEqual(before.map((p) => p.problem.key))
    expect(after.picks.map((p) => p.done)).toEqual([true, false, false])
    expect(after.doneToday).toBe(1)
  })

  it('does not repeat unsolved picks on the following days', () => {
    const { service } = setup()
    const seen: string[] = []
    for (let day = 0; day < 4; day++) {
      vi.setSystemTime(new Date(2026, 11, 21 + day, 10))
      const keys = service.today().picks.map((p) => p.problem.key)
      expect(keys).toHaveLength(3)
      expect(keys.filter((k) => seen.includes(k))).toEqual([])
      seen.push(...keys)
    }
  })

  it('replaces a swapped pick with the same kind, and keeps a skipped one away for a week', () => {
    const { store, service } = setup()
    const first = service.today().picks
    store.setDailyStatus(first[1].id, 'swapped')
    const swapped = service.today().picks
    expect(swapped.filter((p) => p.kind === 'rated')).toHaveLength(1)
    expect(swapped.map((p) => p.problem.key)).not.toContain(first[1].problem.key)

    store.setDailyStatus(first[0].id, 'skipped')
    for (let day = 0; day < 7; day++) {
      vi.setSystemTime(new Date(2026, 11, 21 + day, 10))
      expect(service.today().picks.map((p) => p.problem.key)).not.toContain(first[0].problem.key)
    }
  })

  it('replaces a pick that turns out to have been solved long ago', () => {
    const { store, service } = setup()
    const [first] = service.today().picks
    solve(store, first.problem.key, Date.now(), false)
    const { picks } = service.today()
    expect(picks).toHaveLength(3)
    expect(picks.map((p) => p.problem.key)).not.toContain(first.problem.key)
  })

  it('adds a bonus pick and follows a changed goal', () => {
    const { service } = setup()
    service.today()
    service.bonusPick()
    expect(service.today().picks).toHaveLength(4)
    service.setSettings({ dailyGoal: 5, focus: 'interview' })
    expect(service.today().picks.map((p) => p.kind)).toEqual(Array(6).fill('interview'))
  })

  it('falls back to sheet problems when the rated list can’t be downloaded', async () => {
    vi.useRealTimers()
    stubFetch(() => ({ status: 400, body: 'no' }))
    const service = newService()
    expect(service.today().waiting).toBe(true)
    await vi.waitFor(() => expect(service.today().waiting).toBe(false))
    expect(service.today().picks).toHaveLength(3)
  })
})

describe('goal and streak', () => {
  it('counts revisions and re-solves, once per problem per day', () => {
    const { store, service } = setup()
    const key = `lc:${theGuide.problems[0].slug}`
    solve(store, key, new Date(2026, 11, 10, 9).getTime())
    vi.setSystemTime(new Date(2026, 11, 20, 9))
    service.record(key, 'review', 3, null)
    vi.setSystemTime(new Date(2026, 11, 21, 9))
    service.record(key, 'solve', 3, null)
    service.record(key, 'review', 3, null)
    expect(service.progress()).toMatchObject({ doneToday: 1, streak: 2 })
  })

  it('ignores solves without a known date', () => {
    const { store, service } = setup()
    solve(store, 'lc:old-one', Date.now(), false)
    expect(service.progress()).toMatchObject({ doneToday: 0, streak: 0 })
    expect(store.solvedKeys().has('lc:old-one')).toBe(true)
  })

  it('finds runs and keeps the current one while today is empty', () => {
    const t = '2026-12-21'
    expect(streaks([addDays(t, -1), addDays(t, -2), '2026-11-01'], t)).toEqual({ current: 2, longest: 2 })
    expect(streaks([addDays(t, -2)], t)).toEqual({ current: 0, longest: 1 })
    expect(dateKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })
})

describe('study plan', () => {
  const track = trackProblems(theGuide, 'B')
  const base = { today: '2026-12-21', defaultPerDay: 2, recentPerDay: 0 }

  it('lists each problem once', () => expect(new Set(track.map((p) => p.slug)).size).toBe(track.length))

  it('spreads what is left up to the target date', () => {
    const solved = new Set(track.slice(0, 10).map((p) => `lc:${p.slug}`))
    const plan = studyPlan(track, solved, { ...base, targetDate: '2027-01-20' })
    expect(plan.remaining).toBe(track.length - 10)
    expect(plan.daysLeft).toBe(30)
    expect(plan.weeks.length).toBeLessThanOrEqual(5)
    expect(plan.weeks.flatMap((w) => w.problems)).toHaveLength(plan.remaining)
  })

  it('handles a finished track and projects from the recent pace', () => {
    expect(studyPlan(track, new Set(track.map((p) => `lc:${p.slug}`)), { ...base, targetDate: null })).toMatchObject({ remaining: 0, weeks: [] })
    expect(studyPlan(track.slice(0, 10), new Set(), { ...base, targetDate: null, recentPerDay: 1 }).projected).toBe('2026-12-31')
  })
})

describe('weekly plan', () => {
  const slugs = (service: ReturnType<typeof newService>) => service.plan().weeks[0].problems.map((p) => p.slug)

  it('keeps its list until Monday, then carries over what is unfinished', () => {
    const { store, service } = setup()
    const list = slugs(service)
    expect(list).toHaveLength(14)
    vi.setSystemTime(new Date(2026, 11, 23, 10))
    solve(store, `lc:${list[0]}`)
    expect(slugs(service)).toEqual(list.slice(1))
    expect(service.plan().thisWeek).toEqual(list)
    for (const s of list.slice(1, 13)) solve(store, `lc:${s}`)
    vi.setSystemTime(new Date(2026, 11, 27, 23))
    expect(slugs(service)).toEqual([list[13]])
    vi.setSystemTime(new Date(2026, 11, 28, 0, 1))
    expect(slugs(service)).toHaveLength(14)
    expect(slugs(service)[0]).toBe(list[13])
  })

  it('stays empty once done and leaves later weeks alone', () => {
    const { store, service } = setup()
    const next = service.plan().weeks[1]
    for (const s of slugs(service)) solve(store, `lc:${s}`)
    expect(slugs(service)).toEqual([])
    expect(service.plan().weeks[1]).toEqual(next)
  })

  it('covers only the days left when chosen midweek', () => {
    vi.setSystemTime(new Date(2026, 11, 26, 10))
    expect(slugs(setup().service)).toHaveLength(4)
  })

  it('is chosen again when older solves arrive or the track changes', () => {
    const { store, service } = setup()
    const list = slugs(service)
    solve(store, `lc:${list[0]}`, Date.now(), false)
    solve(store, `lc:${list[1]}`, new Date(2026, 11, 1).getTime())
    expect(service.plan().thisWeek).toHaveLength(14)
    expect(service.plan().thisWeek).not.toContain(list[0])
    const before = service.plan().thisWeek
    store.setSettings({ track: 'A' })
    expect(service.plan().thisWeek).not.toEqual(before)
  })
})

describe('rated picks', () => {
  it('stays near the rating, skips excluded problems and changes with the seed', () => {
    const pool = rated.map((p) => ({ key: p.key, rating: p.rating! }))
    const a = rankRated(pool, 900, new Set(['cf:1000A']), 'a')
    expect(a.map((c) => c.key)).not.toContain('cf:1000A')
    expect(a.map((c) => c.key)).not.toEqual(rankRated(pool, 900, new Set(), 'b').map((c) => c.key))
    expect(rankRated(pool, 3500, new Set(), 'a').length).toBeGreaterThan(0)
    expect(rankRated([], 900, new Set(), 'a')).toEqual([])
  })
  it('raises the level for hard solves, lowers it for easy failures, and ignores easy solves', () => {
    const run = (rating: number, won: boolean, n: number, start = 900) => practiceLevel(Array(n).fill({ rating, won }), start)
    expect(run(1500, true, 10)).toBeGreaterThan(1000)
    expect(run(1500, true, 10)).toBeLessThan(1200)
    expect(run(1500, true, 500)).toBeLessThanOrEqual(1500)
    expect(run(800, true, 50)).toBe(900)
    expect(run(1000, false, 5, 1500)).toBeLessThan(1420)
    expect(run(3000, false, 5)).toBeGreaterThanOrEqual(899)
    expect(run(3000, true, 1)).toBeLessThanOrEqual(920)
  })
  it('picks around the level from solves and failures, never below the official rating', () => {
    const pick = (official: number | null, rating: number, kind: 'solved' | 'undated' | 'failed' | 'failed then solved') => {
      const store = newStore()
      store.cacheSet('cf-problemset', Array.from({ length: 300 }, (_, i) => problem(`cf:${1000 + i}A`, { rating: 100 + i * 10 })))
      store.setSettings({ focus: 'competitive', dailyGoal: 1 })
      store.setSyncState('codeforces', { rating: official })
      const failed: Record<string, number> = {}
      for (let i = 0; i < 40; i++) {
        const p = problem(`cf:${i + 1}B`, { rating })
        const at = Date.now() - (i + 1) * 86_400_000
        store.upsertProblem(p)
        if (kind.startsWith('failed')) failed[p.key] = at
        if (kind !== 'failed') store.addEvent({ key: p.key, at, kind: 'solve', source: 'sync', dated: kind !== 'undated', grade: null, minutes: null })
      }
      store.cacheSet('failed:codeforces', failed)
      return newService(store).today().picks[0].problem.rating!
    }
    const expectNear = (rating: number, level: number) => {
      expect(rating).toBeGreaterThanOrEqual(level - 200)
      expect(rating).toBeLessThanOrEqual(level + 100)
    }
    const after = (rating: number, won: boolean, start: number) => practiceLevel(Array(40).fill({ rating, won }), start)
    expect(after(1500, true, 900)).toBeGreaterThan(1200)
    expectNear(pick(null, 1500, 'solved'), after(1500, true, 900))
    expectNear(pick(1200, 1500, 'solved'), after(1500, true, 1200))
    // A low official rating counts too; the beginner default must not replace it.
    expectNear(pick(600, 500, 'solved'), 600)
    expectNear(pick(1800, 1000, 'solved'), 1800)
    expectNear(pick(null, 1500, 'undated'), 900)
    expectNear(pick(null, 1500, 'failed then solved'), after(1500, true, 900))
    expect(after(800, false, 900)).toBeLessThan(750)
    expectNear(pick(null, 800, 'failed'), after(800, false, 900))
    expectNear(pick(1800, 800, 'failed'), 1800)
  })
  it('favours weak topics without crowding out the others', () => {
    const pool = Array.from({ length: 40 }, (_, i) => ({ key: `cf:${1000 + i}A`, rating: 1000, topic: i % 2 ? 'Graphs' : 'Greedy' }))
    const graphs = (weakness?: Map<string, number>) =>
      Array.from({ length: 200 }, (_, i) => rankRated(pool, 1000, new Set(), `day${i}`, weakness)[0]).filter((c) => Number(c.key.slice(3, -1)) % 2).length
    const weak = graphs(new Map([['Graphs', 0.5]]))
    expect(weak).toBeGreaterThan(graphs() + 20)
    expect(weak).toBeLessThan(190)
    expect(rankRated(pool, 1000, new Set(), 'a', new Map([['Graphs', 0.5]])).find((c) => c.key === 'cf:1001A')?.reasons).toContain('Shore up Graphs')
  })
  it('follows the focus setting', () => {
    expect([0, 1, 2].map((i) => slotKind('both', i))).toEqual(['interview', 'rated', 'interview'])
    expect(slotKind('competitive', 0)).toBe('rated')
  })
})

it('uses each platform’s own day for its daily problem', async () => {
  // 02:00 in India on the 22nd is still the 21st in UTC, LeetCode's clock.
  vi.setSystemTime(Date.parse('2026-12-21T20:30:00Z'))
  let n = 0
  stubFetch((url) =>
    url.includes('leetcode')
      ? { body: { data: { activeDailyCodingChallengeQuestion: { question: { title: `Q${++n}`, titleSlug: `q${n}`, difficulty: 'Easy', topicTags: [] } } } } }
      : { body: { problem_url: 'https://www.geeksforgeeks.org/problems/x/1', problem_name: 'X', difficulty: 'Easy' } }
  )
  const service = newService()
  const title = async () => (await service.platformDailies()).problems[0].title
  expect(await title()).toBe('Q1')
  vi.setSystemTime(Date.parse('2026-12-21T23:59:00Z'))
  expect(await title()).toBe('Q1')
  vi.setSystemTime(Date.parse('2026-12-22T00:01:00Z'))
  expect(await title()).toBe('Q2')
})

it('reviews the last seven days against the seven before', () => {
  const { store, service } = setup()
  const ago = (days: number) => new Date(2026, 11, 21 - days, 9).getTime()
  const event = (key: string, days: number, kind: 'solve' | 'review', grade: 1 | 3) =>
    store.addEvent({ key, at: ago(days), kind, source: 'manual', dated: true, grade, minutes: null })
  expect(service.week()).toMatchObject({ now: { solved: 0, revised: 0, activeDays: 0 }, weak: [], repeated: [], focus: expect.any(String) })

  store.upsertProblem(problem('lc:x', { topic: 'Graphs' }))
  event('lc:x', 0, 'solve', 1)
  event('lc:x', 1, 'solve', 1)
  event('lc:x', 2, 'review', 3)
  solve(store, 'cf:1A', ago(6))
  solve(store, 'cf:2A', ago(7))
  solve(store, 'cf:3A', ago(13))
  solve(store, 'cf:4A', ago(14))
  solve(store, 'cf:5A', ago(1), false)
  const mistake = (pattern: string, days: number) =>
    store.saveMistake(null, { problemKey: null, title: 't', mistake: 'm', why: '', insight: '', pattern, avoid: '' }, ago(days))
  mistake('Off by one', 0)
  mistake('off by one ', 1)
  mistake('Overflow', 2)
  mistake('Overflow', 8)
  mistake('', 3)

  const week = service.week()
  expect(week).toMatchObject({
    now: { solved: 2, revised: 1, activeDays: 4 },
    before: { solved: 2, revised: 0, activeDays: 2 },
    weak: ['Graphs'], mistakes: 4, focus: 'Graphs'
  })
  expect(week.repeated).toMatchObject([{ count: 2 }])
})
