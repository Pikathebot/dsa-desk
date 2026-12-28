import { DAY_MS, addDays, dateKey, dateKeyAtOffset, parseDateKey, streaks, weekStart } from '../shared/dates'
import {
  PLATFORMS,
  PREFIX,
  type Activity,
  type ChatMessage,
  type Contest,
  type DailyPick,
  type Grade,
  type Guide,
  type GuideDetails,
  type Mock,
  type Platform,
  type Problem,
  type Settings,
  type Timer
} from '../shared/types'
import { PRESET_LABEL, buildSystem, callGemini, presetPrompt, type Preset } from './ai'
import type { Store } from './db'
import { askedAt, detailsOf, trackProblems } from './engine/guide'
import { practiceLevel, rankInterview, rankRated, slotKind, studyPlan, topicWeakness, type Candidate } from './engine/plan'
import { schedule } from './engine/revision'
import { atcoderProblemset, codeforcesProblemset, type SyncContext } from './sync'
import * as atcoder from './sync/atcoder'
import * as codeforces from './sync/codeforces'
import * as gfg from './sync/gfg'
import { parseLink } from './sync/skillrack'
import * as leetcode from './sync/leetcode'

export interface Crypt {
  encrypt(text: string): string
  decrypt(stored: string): string
}
export type SecretName = 'gemini' | 'leetcode' | 'skillrack'

const CONTEST_FETCHERS = {
  leetcode: leetcode.fetchContests,
  codeforces: codeforces.fetchContests,
  atcoder: atcoder.fetchContests,
  gfg: gfg.fetchContests
}
/** Changing any of these re-picks today's unsolved problems. */
const PICK_SETTINGS: (keyof Settings)[] = ['dailyGoal', 'focus', 'track', 'targetCompanies', 'targetDate']
/** How many days an unsolved pick stays away before it can return. */
const ROTATE_DAYS = 3
const SKIP_DAYS = 7
const IST_OFFSET_MIN = 330

type RatedPlatform = 'codeforces' | 'atcoder'
const RATED = {
  codeforces: { cache: 'cf-problemset', load: codeforcesProblemset, fallback: 900 },
  atcoder: { cache: 'ac-problemset', load: atcoderProblemset, fallback: 400 }
}

export class Service {
  private bySlug: Map<string, Guide['problems'][number]>
  private ratedLoading = new Map<RatedPlatform, Promise<void>>()
  private ratedFailed = new Set<RatedPlatform>()
  private contestFetch: Promise<void> | null = null

  constructor(
    readonly store: Store,
    readonly guide: Guide,
    private crypt: Crypt,
    /** Called when something finishes in the background and screens should refresh. */
    private onChange: () => void
  ) {
    this.bySlug = new Map([...guide.problems].reverse().map((p) => [p.slug, p]))
    this.seedSheet()
  }

  /** Makes sure every sheet problem is in the database. Needed again after a restore. */
  seedSheet(): void {
    this.store.transaction(() => {
      for (const p of this.bySlug.values()) {
        this.store.upsertProblem({ key: `lc:${p.slug}`, platform: 'leetcode', title: p.title, url: p.url, difficulty: p.difficulty, rating: null, topic: p.topic, guideNo: p.no })
      }
    })
  }

  get syncContext(): SyncContext {
    return {
      store: this.store,
      sheet: new Set([...this.bySlug.keys()].map((s) => `lc:${s}`)),
      leetcodeSession: () => this.secret('leetcode'),
      skillrackLink: () => this.secret('skillrack')
    }
  }

  // Secrets
  secret(name: SecretName): string | null {
    const stored = this.store.getSecret(name)
    if (!stored) return null
    try {
      return this.crypt.decrypt(stored)
    } catch {
      // Encrypted under another Windows account; it can't be recovered here.
      return null
    }
  }
  setSecret(name: SecretName, value: string): void {
    let v = value.trim()
    if (name !== 'skillrack') return this.store.setSecret(name, v ? this.crypt.encrypt(v) : null)
    const next = v ? parseLink(v) : null
    v = next?.url ?? ''
    const before = this.secret('skillrack')
    const encrypted = v ? this.crypt.encrypt(v) : null
    this.store.transaction(() => {
      this.store.setSecret(name, encrypted)
      // Same profile with a new key: keep its history.
      if (!next || (before && parseLink(before).id !== next.id)) this.store.resetSkillrack()
    })
  }

  // Settings
  setSettings(patch: Partial<Settings>): { settings: Settings; renamed: Platform[] } {
    const before = this.store.getSettings()
    const settings = this.store.setSettings(patch)
    const renamed = PLATFORMS.filter((p) => before.usernames[p].trim() !== settings.usernames[p].trim())
    for (const p of renamed) this.store.resetPlatform(p)
    if (PICK_SETTINGS.some((k) => k in patch && JSON.stringify(before[k]) !== JSON.stringify(settings[k]))) this.store.clearOpenDaily(dateKey())
    return { settings, renamed }
  }

  // Shared lookups
  private track() {
    return trackProblems(this.guide, this.store.getSettings().track)
  }
  private sheetEntry(key: string) {
    return key.startsWith(PREFIX.leetcode) ? this.bySlug.get(key.slice(3)) : undefined
  }
  private details(key: string): GuideDetails | null {
    const p = this.sheetEntry(key)
    return p ? detailsOf(this.guide, p) : null
  }
  private company(details: GuideDetails, targets: string[]): string | null {
    return targets.find((c) => askedAt(details, c)) ?? null
  }

  // Study plan
  plan() {
    const s = this.store.getSettings()
    const today = dateKey()
    const track = this.track()
    const keys = new Set(track.map((p) => `lc:${p.slug}`))
    const since = Date.now() - 14 * DAY_MS
    const recent = new Set(this.store.events().filter((e) => e.kind === 'solve' && e.dated && e.at >= since && keys.has(e.key)).map((e) => e.key))
    const slots = Array.from({ length: s.dailyGoal }, (_, i) => slotKind(s.focus, i)).filter((k) => k === 'interview').length
    const solved = this.store.solvedKeys()
    const monday = weekStart(today)
    // A new week, or a change of track or pace, gets a new list.
    const id = [monday, s.track, s.targetDate || slots].join(' ')
    const saved = this.store.cacheGet<{ id: string; slugs: string[] }>('week-plan')
    // Solves from before this week that arrive later (such as a first sync) mean the list was chosen without them.
    const active = this.store.activeKeysSince(parseDateKey(monday).getTime())
    const stale = saved?.id !== id || saved.slugs.some((slug) => solved.has(`lc:${slug}`) && !active.has(`lc:${slug}`))
    const plan = studyPlan(track, solved, {
      today,
      targetDate: s.targetDate && s.targetDate > today ? s.targetDate : null,
      defaultPerDay: Math.max(0.5, slots),
      recentPerDay: recent.size / 14,
      thisWeek: stale ? null : saved.slugs
    })
    if (stale && plan.thisWeek.length) this.store.cacheSet('week-plan', { id, slugs: plan.thisWeek })
    return plan
  }

  // Daily picks
  /** Weakness per topic over the last 30 days. A problem counts once a day, as failed if anything went wrong. */
  private weakness(): Map<string, number> {
    const now = Date.now()
    const since = now - 30 * DAY_MS
    const attempts = new Map<string, { topic: string; failed: boolean; daysAgo: number }>()
    const add = (key: string | null, at: number, failed: boolean) => {
      const topic = key && at >= since && this.store.getProblem(key)?.topic
      if (!topic) return
      const id = `${dateKey(at)} ${key}`
      attempts.set(id, { topic, failed: failed || !!attempts.get(id)?.failed, daysAgo: Math.max(0, (now - at) / DAY_MS) })
    }
    for (const e of this.store.events()) if (e.dated) add(e.key, e.at, e.grade === 1)
    for (const m of this.store.listMistakes()) add(m.problemKey, m.createdAt, true)
    for (const platform of ['codeforces', 'atcoder'] as const) for (const f of this.unsolvedFailures(platform)) add(f.key, f.at, true)
    return topicWeakness([...attempts.values()])
  }

  private todayTopics(): Set<string> {
    const date = dateKey()
    const open = this.store.dailyRows(date, date).filter((r) => r.status === 'open')
    return new Set(open.flatMap((r) => this.store.getProblem(r.key)?.topic ?? []))
  }

  private interviewCandidates(exclude: Set<string>, recent: Set<string>): Candidate[] {
    const targets = this.store.getSettings().targetCompanies
    return rankInterview({
      track: this.track(),
      solved: this.store.solvedKeys(),
      thisWeek: new Set(this.plan().weeks[0]?.problems.map((p) => p.no)),
      weakness: this.weakness(),
      todayTopics: this.todayTopics(),
      company: (p) => this.company(detailsOf(this.guide, p), targets),
      recent
    }).filter((c) => !exclude.has(c.key))
  }

  /** Problems with wrong submissions that were never solved. Wrong tries before a solve are normal and don't count. */
  private unsolvedFailures(platform: RatedPlatform): { key: string; at: number }[] {
    const solved = this.store.solvedKeys()
    return Object.entries(this.store.cacheGet<Record<string, number>>(`failed:${platform}`) ?? {})
      .filter(([key]) => !solved.has(key))
      .map(([key, at]) => ({ key, at }))
  }

  /** The level from practice, starting at the official rating if there is one and never below it. */
  private level(platform: RatedPlatform): number {
    const results = new Map<string, { rating: number; won: boolean; at: number }>()
    const ratings = new Map(this.store.solvedProblems().filter((p) => p.platform === platform).map((p) => [p.key, p.rating]))
    for (const e of this.store.events()) {
      const rating = ratings.get(e.key)
      if (e.kind !== 'solve' || !e.dated || rating == null) continue
      const seen = results.get(e.key)
      if (!seen) results.set(e.key, { rating, won: e.grade !== 1, at: e.at })
      else if (e.grade != null) seen.won = e.grade !== 1
    }
    for (const { key, at } of this.unsolvedFailures(platform)) {
      const rating = this.store.getProblem(key)?.rating
      if (rating != null) results.set(key, { rating, won: false, at })
    }
    const official = this.store.getSyncState(platform).rating
    const practised = practiceLevel([...results.values()].sort((a, b) => a.at - b.at), official ?? RATED[platform].fallback)
    return Math.max(official ?? -Infinity, practised)
  }

  private ratedPlatforms(): RatedPlatform[] {
    const names = this.store.getSettings().usernames
    const set = (['codeforces', 'atcoder'] as const).filter((p) => names[p].trim())
    return set.length ? set : ['codeforces']
  }

  /** A platform's problem list from the cache, however old. Missing or old lists are fetched in the background. */
  private ratedSet(platform: RatedPlatform): Problem[] | null {
    const { cache, load } = RATED[platform]
    if (!this.store.cacheGet(cache, 7 * DAY_MS) && !this.ratedLoading.has(platform) && !this.ratedFailed.has(platform)) {
      this.ratedLoading.set(
        platform,
        load(this.store)
          .then(() => {})
          .catch(() => void this.ratedFailed.add(platform))
          .finally(() => {
            this.ratedLoading.delete(platform)
            this.onChange()
          })
      )
    }
    return this.store.cacheGet<Problem[]>(cache)
  }
  /** Lets a failed problem-list download be tried again. */
  retryRated(): void {
    this.ratedFailed.clear()
  }

  private ratedCandidates(platform: RatedPlatform, exclude: Set<string>, seed: string): Candidate[] | null {
    const set = this.ratedSet(platform)
    if (!set) return null
    const pool = set.filter((p): p is Problem & { rating: number } => p.rating != null && (platform !== 'atcoder' || p.key.startsWith('ac:abc')))
    const solved = this.store.solvedKeys()
    const picked = rankRated(pool, this.level(platform), new Set([...solved, ...exclude]), seed, this.weakness())
    const byKey = new Map(set.map((p) => [p.key, p]))
    for (const c of picked.slice(0, 1)) this.store.upsertProblem(byKey.get(c.key)!)
    return picked
  }

  /** Tops today's picks up to the goal. Returns true if some are still waiting for a problem list. */
  private fillPicks(date: string): boolean {
    const s = this.store.getSettings()
    const target = s.dailyGoal + (this.store.cacheGet<number>(`bonus:${date}`) ?? 0)
    // A pick that turns out to have been solved before today (after an import, say) isn't practice; replace it.
    const solved = this.store.solvedKeys()
    const activeToday = this.store.activeKeysSince(parseDateKey(date).getTime())
    for (const r of this.store.dailyRows(date, date)) {
      if (r.status === 'open' && solved.has(r.key) && !activeToday.has(r.key)) this.store.setDailyStatus(r.id, 'swapped')
    }
    const rows = this.store.dailyRows(addDays(date, -SKIP_DAYS), date)
    const today = rows.filter((r) => r.date === date)
    const exclude = new Set(rows.filter((r) => r.date === date || r.status === 'skipped').map((r) => r.key))
    const recent = new Set(rows.filter((r) => r.date !== date && r.date >= addDays(date, -ROTATE_DAYS)).map((r) => r.key))
    const have = { interview: 0, rated: 0 }
    for (const r of today) if (r.status === 'open') have[r.kind]++

    const want = { interview: 0, rated: 0 }
    let waiting = false
    const platforms = this.ratedPlatforms()
    const dayNo = Math.floor(parseDateKey(date).getTime() / DAY_MS)
    let open = have.interview + have.rated
    for (let i = 0; i < target && open < target; i++) {
      const kind = slotKind(s.focus, i)
      if (++want[kind] <= have[kind]) continue
      let choice: Candidate | undefined
      let used = kind
      if (kind === 'rated') {
        const platform = platforms[(dayNo + want.rated) % platforms.length]
        const found = this.ratedCandidates(platform, new Set([...exclude, ...recent]), `${date}:${platform}`)
        if (!found && !this.ratedFailed.has(platform)) {
          waiting = true
          continue
        }
        choice = found?.[0]
      }
      if (!choice) {
        choice = this.interviewCandidates(exclude, recent)[0]
        used = 'interview'
      }
      if (!choice) continue
      this.store.addDaily(date, choice.key, used, choice.reasons)
      exclude.add(choice.key)
      open++
    }
    return waiting
  }

  today() {
    const date = dateKey()
    const waiting = this.fillPicks(date)
    const solved = this.store.solvedKeys()
    const picks = this.store
      .dailyRows(date, date)
      .filter((r) => r.status === 'open')
      .flatMap((r): DailyPick[] => {
        const problem = this.store.getProblem(r.key)
        return problem ? [{ id: r.id, problem, kind: r.kind, reasons: r.reasons, done: solved.has(r.key) }] : []
      })
    const endOfToday = parseDateKey(addDays(date, 1)).getTime()
    return {
      date,
      picks,
      waiting,
      due: this.store.cards().filter((c) => c.due < endOfToday).map(({ card: _, ...c }) => c),
      ...this.progress()
    }
  }
  bonusPick(): void {
    const key = `bonus:${dateKey()}`
    this.store.cacheSet(key, (this.store.cacheGet<number>(key) ?? 0) + 1)
  }

  /** Goal and streak. Revisions and re-solves count, and each problem counts once a day. */
  progress() {
    const today = dateKey()
    const days = this.store.activeDays()
    const { current, longest } = streaks(days.map((d) => d.day), today)
    return {
      doneToday: days.find((d) => d.day === today)?.count ?? 0,
      goal: this.store.getSettings().dailyGoal,
      streak: current,
      longestStreak: longest
    }
  }

  /** The official daily problems. Their day follows the platform's clock, not the user's. */
  async platformDailies(): Promise<{ problems: (Problem & { solved: boolean })[]; errors: string[] }> {
    const errors: string[] = []
    const get = async (name: string, day: string, fetch: () => Promise<Problem>) => {
      const key = `daily:${name}:${day}`
      const hit = this.store.cacheGet<Problem>(key)
      if (hit) return hit
      try {
        const p = await fetch()
        this.store.upsertProblem(p)
        this.store.cacheSet(key, p)
        return p
      } catch (e) {
        errors.push((e as Error).message)
        return null
      }
    }
    const list = await Promise.all([
      get('leetcode', dateKeyAtOffset(0), leetcode.fetchDaily),
      get('gfg', dateKeyAtOffset(IST_OFFSET_MIN), gfg.fetchDaily)
    ])
    const solved = this.store.solvedKeys()
    return { problems: list.filter((p) => p != null).map((p) => ({ ...p, solved: solved.has(p.key) })), errors }
  }

  // Solving and revising
  record(key: string, kind: 'solve' | 'review', grade: Grade, minutes: number | null): void {
    if (!this.store.getProblem(key)) throw new Error('That problem isn’t in your library.')
    const now = Date.now()
    this.store.transaction(() => {
      this.store.addEvent({ key, at: now, kind, source: 'manual', dated: true, grade, minutes })
      this.store.setCard(schedule(key, this.store.getCard(key), grade, now))
      if (this.timer()?.key === key) this.store.cacheDelete('timer')
    })
  }

  problems() {
    const targets = this.store.getSettings().targetCompanies
    const inTrack = new Set(this.track().map((p) => p.no))
    const solved = new Map(this.store.solvedProblems().map((p) => [p.key, p]))
    const sheet = [...this.bySlug.values()].sort((a, b) => a.no - b.no).map((p) => {
      const key = `lc:${p.slug}`
      const d = detailsOf(this.guide, p)
      return {
        key,
        platform: 'leetcode' as Platform,
        title: p.title,
        url: p.url,
        difficulty: p.difficulty as string | null,
        rating: null as number | null,
        topic: p.topic as string | null,
        guideNo: p.no as number | null,
        solved: solved.has(key),
        lastAt: solved.get(key)?.lastAt ?? null,
        inTrack: inTrack.has(p.no),
        company: this.company(d, targets),
        priority: p.priority
      }
    })
    const others = [...solved.values()]
      .filter((p) => !this.sheetEntry(p.key))
      .map(({ times: _, ...p }) => ({ ...p, solved: true, inTrack: false, company: null, priority: 0 }))
    return [...sheet, ...others]
  }

  problem(key: string) {
    const problem = this.store.getProblem(key)
    if (!problem) throw new Error('That problem isn’t in your library.')
    return {
      problem,
      details: this.details(key),
      history: this.store.events().filter((e) => e.key === key).reverse(),
      due: this.store.getCard(key)?.due ?? null,
      note: this.store.getNote(key),
      mistakes: this.store.listMistakes().filter((m) => m.problemKey === key)
    }
  }

  revisions() {
    return this.store.cards().map(({ card, ...p }) => ({ ...p, reps: JSON.parse(card).reps as number, lapses: JSON.parse(card).lapses as number }))
  }

  // Timer: lives in the database, so it survives closing the window or restarting.
  timer(): Timer | null {
    return this.store.cacheGet<Timer>('timer')
  }
  startTimer(key: string): void {
    const t = this.timer()
    if (t?.key === key) {
      if (t.startedAt == null) this.store.cacheSet('timer', { ...t, startedAt: Date.now() })
      return
    }
    const problem = this.store.getProblem(key)
    if (problem) this.store.cacheSet('timer', { key, title: problem.title, startedAt: Date.now(), elapsedMs: 0 } satisfies Timer)
  }
  pauseTimer(): void {
    const t = this.timer()
    if (t?.startedAt != null) this.store.cacheSet('timer', { ...t, startedAt: null, elapsedMs: t.elapsedMs + Date.now() - t.startedAt })
  }
  clearTimer(): void {
    this.store.cacheDelete('timer')
  }

  // Practice
  mocks() {
    const events = this.store.events().filter((e) => e.kind === 'solve' && e.dated)
    const now = Date.now()
    const list = this.store.mocks().map(({ keys, ...m }): Mock => {
      const deadline = m.startedAt + m.durationMin * 60_000
      if (m.finishedAt == null && now > deadline) {
        this.store.finishMock(m.id, deadline)
        m.finishedAt = deadline
      }
      const end = m.finishedAt ?? now
      return {
        ...m,
        problems: keys
          .map((k) => this.store.getProblem(k))
          .filter((p) => p != null)
          .map((p) => ({ ...p, solved: events.some((e) => e.key === p.key && e.at >= m.startedAt && e.at <= end) }))
      }
    })
    return {
      active: list.find((m) => m.finishedAt == null) ?? null,
      past: list.filter((m) => m.finishedAt != null),
      sets: this.guide.simulations.map((s) => ({ id: s.id, name: s.name })),
      targets: this.store.getSettings().targetCompanies
    }
  }
  /** Starts a set from the guide, or three unsolved problems asked at a company. */
  startMock(from: { set: number } | { company: string }, durationMin: number): void {
    if (this.mocks().active) throw new Error('Finish the current mock interview first.')
    let name: string
    let numbers: number[]
    if ('set' in from) {
      const set = this.guide.simulations.find((s) => s.id === from.set)
      if (!set) throw new Error('That mock interview doesn’t exist.')
      name = set.name
      numbers = set.problems
    } else {
      name = `${from.company} mock`
      const solved = this.store.solvedKeys()
      const pool = [...this.bySlug.values()]
        .filter((p) => askedAt(detailsOf(this.guide, p), from.company))
        .sort((a, b) => Number(solved.has(`lc:${a.slug}`)) - Number(solved.has(`lc:${b.slug}`)) || b.priority - a.priority || Math.random() - 0.5)
      const medium = pool.filter((p) => p.difficulty === 'Medium').slice(0, 2)
      numbers = [...medium, ...pool.filter((p) => !medium.includes(p))].slice(0, 3).map((p) => p.no)
    }
    const keys = numbers.map((n) => `lc:${this.guide.problems.find((p) => p.no === n)!.slug}`)
    this.store.startMock(name, durationMin, keys)
  }

  upsolve(): Problem[] {
    const solved = this.store.solvedKeys()
    return (['codeforces', 'atcoder'] as const)
      .flatMap((platform) => {
        const max = this.level(platform) + 400
        return (this.store.cacheGet<Problem[]>(`upsolve:${platform}`) ?? []).filter((p) => (p.rating ?? Infinity) <= max)
      })
      .filter((p) => !solved.has(p.key))
      .sort((a, b) => (a.rating ?? 0) - (b.rating ?? 0))
  }

  // Contests
  cachedContests(): Contest[] {
    const now = Date.now()
    const follow = new Set(this.store.getSettings().contestPlatforms)
    return (this.store.cacheGet<{ contests: Contest[] }>('contests', 7 * DAY_MS)?.contests ?? [])
      .filter((c) => follow.has(c.platform) && c.start + c.durationMin * 60_000 > now && c.start < now + 21 * DAY_MS)
      .sort((a, b) => a.start - b.start)
  }
  async contests(force = false) {
    if (force || !this.store.cacheGet('contests', 6 * 3_600_000)) {
      this.contestFetch ??= this.fetchContests().finally(() => (this.contestFetch = null))
      await this.contestFetch
    }
    return { contests: this.cachedContests(), errors: this.store.cacheGet<{ errors: string[] }>('contests')?.errors ?? [] }
  }
  private async fetchContests(): Promise<void> {
    const prev = this.store.cacheGet<{ contests: Contest[] }>('contests')?.contests ?? []
    const errors: string[] = []
    const lists = await Promise.all(
      PLATFORMS.map((p) =>
        CONTEST_FETCHERS[p]().catch((e: Error) => {
          errors.push(e.message)
          return prev.filter((c) => c.platform === p)
        })
      )
    )
    this.store.cacheSet('contests', { contests: lists.flat(), errors })
  }

  /** Null until a profile is linked. */
  skillrack() {
    if (!this.store.getSecret('skillrack')) return null
    const { lastOk, error } = this.store.getSyncState('skillrack')
    return { lastOk, error, totals: this.store.skillrackTotals() }
  }

  // Stats
  platforms() {
    const names = this.store.getSettings().usernames
    const solved = [...this.store.solvedKeys()]
    return PLATFORMS.map((platform) => {
      const s = this.store.getSyncState(platform)
      const local = solved.filter((k) => k.startsWith(PREFIX[platform])).length
      return { ...s, platform, username: names[platform], solved: Math.max(local, s.remoteTotal ?? 0) }
    })
  }
  /** The last seven days including today, next to the seven before them. */
  week() {
    const today = dateKey()
    const events = this.store.events().filter((e) => e.dated)
    const active = this.store.activeDays()
    const skillrack = this.store.skillrackDays()
    const period = (from: string, to: string) => {
      const within = (day: string) => day >= from && day <= to
      const problems = (kind: Activity['kind']) => new Set(events.filter((e) => e.kind === kind && within(dateKey(e.at))).map((e) => e.key)).size
      return {
        solved: problems('solve') + skillrack.filter((d) => within(d.day)).reduce((a, d) => a + d.solved, 0),
        revised: problems('review'),
        activeDays: active.filter((d) => within(d.day)).length
      }
    }
    const from = addDays(today, -6)
    const mistakes = this.store.listMistakes().filter((m) => dateKey(m.createdAt) >= from)
    const patterns = new Map<string, { name: string; count: number }>()
    for (const m of mistakes) {
      const name = m.pattern.trim()
      if (name) patterns.set(name.toLowerCase(), { name, count: (patterns.get(name.toLowerCase())?.count ?? 0) + 1 })
    }
    const repeated = [...patterns.values()].filter((p) => p.count > 1).sort((a, b) => b.count - a.count)
    const weak = [...this.weakness()].filter(([, w]) => w > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([topic]) => topic)
    return {
      now: period(from, today),
      before: period(addDays(today, -13), addDays(today, -7)),
      weak,
      mistakes: mistakes.length,
      repeated,
      /** What went badly comes first, then what the study plan has next. */
      focus: weak[0] ?? repeated[0]?.name ?? this.plan().weeks.flatMap((w) => w.problems)[0]?.topic ?? null
    }
  }
  stats() {
    const today = dateKey()
    const solved = this.store.solvedKeys()
    const counts = new Map(this.store.activeDays().map((d) => [d.day, d.count]))
    const heatmap = Array.from({ length: 364 }, (_, i) => addDays(today, i - 363)).map((day) => ({ day, count: counts.get(day) ?? 0 }))
    const events = this.store.events()
    const reviews = events.filter((e) => e.kind === 'review')
    const track = this.track()
    const coverage = <T extends string>(names: T[], of: (p: (typeof track)[number]) => string) =>
      names
        .map((name) => {
          const ps = track.filter((p) => of(p) === name)
          return { name, total: ps.length, solved: ps.filter((p) => solved.has(`lc:${p.slug}`)).length }
        })
        .filter((x) => x.total > 0)
    const targets = this.store.getSettings().targetCompanies
    const platforms = this.platforms()
    const skillrack = this.skillrack()
    return {
      ...this.progress(),
      heatmap,
      week: this.week(),
      platforms,
      skillrack,
      solvedTotal: platforms.reduce((a, p) => a + p.solved, skillrack?.totals?.solved ?? 0),
      topics: coverage(this.guide.topics.map((t) => t.name), (p) => p.topic),
      difficulty: coverage(['Easy', 'Medium', 'Hard'], (p) => p.difficulty),
      companies: targets.map((name) => {
        const ps = [...this.bySlug.values()].filter((p) => askedAt(detailsOf(this.guide, p), name))
        return { name, total: ps.length, solved: ps.filter((p) => solved.has(`lc:${p.slug}`)).length }
      }),
      ratings: PLATFORMS.map((platform) => ({ platform, points: this.store.ratingHistory(platform) })).filter((r) => r.points.length > 1),
      minutes: events.reduce((a, e) => a + (e.minutes ?? 0), 0),
      reviews: reviews.length,
      remembered: reviews.length ? reviews.filter((e) => (e.grade ?? 3) > 1).length / reviews.length : null,
      plan: this.plan()
    }
  }
  /** Readiness for each target company, or for the most-asked ones before any are chosen. */
  companyPrep() {
    const targets = this.store.getSettings().targetCompanies
    const solved = this.store.solvedKeys()
    return (targets.length ? targets : this.companies().slice(0, 4)).map((name) => {
      const all = [...this.bySlug.values()].filter((p) => askedAt(detailsOf(this.guide, p), name))
      const open = all.filter((p) => !solved.has(`lc:${p.slug}`))
      return {
        name,
        total: all.length,
        solved: all.length - open.length,
        mustDo: open.filter((p) => p.priority === 5).length,
        next: open
          .sort((a, b) => a.level - b.level || b.priority - a.priority || a.no - b.no)
          .slice(0, 4)
          .map((p) => this.store.getProblem(`lc:${p.slug}`)!)
      }
    })
  }
  companies(): string[] {
    const count = new Map<string, number>()
    for (const p of this.guide.problems) for (const c of p.details.companies ?? []) count.set(c, (count.get(c) ?? 0) + 1)
    return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([c]) => c)
  }

  // AI tutor. The chat key is a problem key, or "mistakes" for the mistakes log as a whole.
  chat(key: string): ChatMessage[] {
    return this.store.getChat<ChatMessage>(key)
  }
  clearChat(key: string): void {
    this.store.setChat(key, [])
  }
  async ask(key: string, preset: Preset | null, text: string, onText?: (text: string) => void): Promise<ChatMessage[]> {
    const apiKey = this.secret('gemini')
    if (!apiKey) throw new Error('Add a Gemini key in Settings first.')
    if (!preset && !text.trim()) throw new Error('Type a question first.')
    const problem = this.store.getProblem(key)
    const all = this.store.listMistakes()
    const mistakes = problem
      ? all.filter((m) => m.problemKey === key || (m.problemKey && problem.topic && this.store.getProblem(m.problemKey)?.topic === problem.topic)).slice(0, 5)
      : all.slice(0, 30)
    const system = buildSystem({ problem, statement: problem && (await this.statement(problem)), details: this.details(key), mistakes })
    const history = this.chat(key)
    const answer = await callGemini(apiKey, this.store.getSettings().aiModel, system, history, preset ? presetPrompt(preset, text) : text, onText)
    const shown = preset ? [PRESET_LABEL[preset], text].filter(Boolean).join('\n\n') : text
    // Read again: the chat may have changed while we waited.
    const next: ChatMessage[] = [...this.chat(key), { role: 'user', text: shown }, { role: 'model', text: answer }]
    this.store.setChat(key, next)
    return next
  }
  private async statement(p: Problem): Promise<string | null> {
    const cacheKey = `statement:${p.key}`
    const hit = this.store.cacheGet<string>(cacheKey)
    if (hit) return hit
    // shortcut: Codeforces and GeeksforGeeks statements aren't fetched, the tutor asks for a paste; add when they offer an API.
    const text = await (
      p.platform === 'leetcode' ? leetcode.fetchStatement(p.key.slice(3)) : p.platform === 'atcoder' ? atcoder.fetchStatement(p.url) : Promise.resolve(null)
    ).catch(() => null)
    if (text) this.store.cacheSet(cacheKey, text)
    return text
  }
}
