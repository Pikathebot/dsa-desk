import { PLATFORM_LABEL, PREFIX, type Platform, type Problem, type SyncState } from '../../shared/types'
import { DAY_MS, dateKey } from '../../shared/dates'
import type { Store } from '../db'
import { schedule } from '../engine/revision'
import * as atcoder from './atcoder'
import * as codeforces from './codeforces'
import * as gfg from './gfg'
import * as leetcode from './leetcode'

export interface SyncContext {
  store: Store
  /** Keys on the problem sheet; dated solves of these join the revision queue. */
  sheet: Set<string>
  leetcodeSession(): string | null
  skillrackLink(): string | null
}
export interface SyncResult {
  platform: SyncState['platform']
  ok: boolean
  added: number
  message: string
}

/** Codeforces can publish a submission late, so every incremental sync looks back a little. */
const OVERLAP_SEC = (3 * DAY_MS) / 1000

/** What a platform sync learned. Nothing is written until the whole fetch has succeeded. */
interface Fetched {
  dated: { problem: Problem; at: number }[]
  undated: Problem[]
  state: Partial<SyncState>
  history: { t: number; rating: number }[]
  /** Problems of recent contests; which are within reach is decided when they are shown. */
  upsolve?: Problem[]
  failed?: { problem: Problem; at: number }[]
  /** Codeforces contests taken part in, with the time of the last submission. */
  contests?: Record<string, number>
}

const maxRating = (h: { rating: number }[]) => (h.length ? Math.max(...h.map((x) => x.rating)) : null)

export async function codeforcesProblemset(store: Store): Promise<Problem[]> {
  const hit = store.cacheGet<Problem[]>('cf-problemset', 3 * DAY_MS)
  if (hit) return hit
  const set = await codeforces.fetchProblemset()
  store.cacheSet('cf-problemset', set)
  return set
}
export async function atcoderProblemset(store: Store): Promise<Problem[]> {
  const hit = store.cacheGet<Problem[]>('ac-problemset', 7 * DAY_MS)
  if (hit) return hit
  const set = await atcoder.fetchProblemset()
  store.cacheSet('ac-problemset', set)
  return set
}

const FETCH: Record<Platform, (ctx: SyncContext, user: string) => Promise<Fetched>> = {
  async leetcode({ store, leetcodeSession }, user) {
    const profile = await leetcode.fetchProfile(user)
    const dated: Fetched['dated'] = []
    for (const s of await leetcode.fetchRecentAccepted(user)) {
      const problem = store.getProblem(`lc:${s.slug}`) ?? (await leetcode.fetchQuestion(s.slug).catch(() => null))
      if (problem) dated.push({ problem, at: s.at })
    }

    // The full list costs one request per 100 problems, so fetch it only when something is missing.
    const known = new Set([...store.solvedKeys()].filter((k) => k.startsWith(PREFIX.leetcode)))
    for (const d of dated) known.add(d.problem.key)
    const missing = profile.solved - known.size
    let undated: Problem[] = []
    let warning: string | null = null
    const session = leetcodeSession()
    if (missing > 0) {
      if (!session) warning = `${missing} older solves can’t be listed without a LeetCode cookie. Add one in Settings.`
      else {
        const owner = await leetcode.fetchSessionUser(session)
        if (!owner) warning = 'Your LeetCode cookie has expired. Paste a new one in Settings.'
        else if (owner.toLowerCase() !== user.toLowerCase()) warning = `Your LeetCode cookie belongs to “${owner}”, not “${user}”.`
        else undated = await leetcode.fetchAllSolved(session)
      }
    }
    return {
      dated,
      undated,
      history: profile.history,
      state: { rating: profile.rating, maxRating: maxRating(profile.history), remoteTotal: profile.solved, warning }
    }
  },

  async codeforces({ store }, handle) {
    const cursor = store.getSyncState('codeforces').cursor
    const info = await codeforces.fetchUser(handle)
    const history = await codeforces.fetchRatingHistory(handle)
    const since = cursor == null ? null : cursor - OVERLAP_SEC
    // Wrong submissions weren't kept before, so read the whole history once.
    const subs = await codeforces.fetchSubmissions(handle, store.cacheGet('failed:codeforces') ? since : null)
    const dated = subs.accepted.filter((d) => since == null || d.at / 1000 >= since)
    const contests: Record<string, number> = { ...store.cacheGet<Record<string, number>>('contests:codeforces'), ...subs.contests }
    const joined = { ...contests, ...Object.fromEntries(history.map((h) => [h.contestId, h.t])) }
    const recent = new Set(Object.entries(joined).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id]) => Number(id)))
    const upsolve = recent.size
      ? (await codeforcesProblemset(store)).filter((p) => recent.has(Number(/^cf:(\d+)/.exec(p.key)?.[1])))
      : []
    const newest = Math.max(cursor ?? 0, ...dated.map((d) => d.at / 1000))
    return { dated, undated: [], history, upsolve, failed: subs.failed, contests, state: { ...info, cursor: newest || null, warning: null } }
  },

  async atcoder({ store }, user) {
    const all = await atcoderProblemset(store)
    const history = await atcoder.fetchRatingHistory(user)
    const rated = history.filter((h) => h.rated)
    const rating = rated.at(-1)?.rating ?? null
    const { accepted, failed } = await atcoder.fetchSubmissions(user, new Map(all.map((p) => [p.key, p])))
    const recent = new Set(history.slice(-10).map((h) => h.contest))
    const upsolve = all.filter((p) => recent.has(/contests\/([^/]+)/.exec(p.url)![1]))
    return {
      dated: accepted,
      undated: [],
      history: rated,
      upsolve,
      failed,
      state: { rating, maxRating: maxRating(rated), warning: null }
    }
  },

  async gfg({ store }, handle) {
    const solved = await gfg.fetchSolved(handle)
    const known = store.solvedKeys()
    const fresh = solved.filter((p) => !known.has(p.key))
    // No dates from GeeksforGeeks. New solves count as today only if we also looked within the last day.
    const lastOk = store.getSyncState('gfg').lastOk
    const now = Date.now()
    const recent = lastOk != null && now - lastOk < DAY_MS
    return {
      dated: recent ? fresh.map((problem) => ({ problem, at: now })) : [],
      undated: recent ? [] : fresh,
      history: [],
      state: { remoteTotal: solved.length, warning: null }
    }
  }
}

function save(ctx: SyncContext, platform: Platform, f: Fetched): number {
  const { store, sheet } = ctx
  return store.transaction(() => {
    const before = store.solvedKeys()
    const added = new Set<string>()
    for (const { problem, at } of f.dated) {
      store.upsertProblem(problem)
      store.addEvent({ key: problem.key, at, kind: 'solve', source: 'sync', dated: true, grade: null, minutes: null })
      if (!before.has(problem.key)) added.add(problem.key)
      if (sheet.has(problem.key) && !store.getCard(problem.key)) store.setCard(schedule(problem.key, null, 3, at))
    }
    const now = Date.now()
    for (const p of f.undated) {
      store.upsertProblem(p)
      if (before.has(p.key) || added.has(p.key)) continue
      store.addEvent({ key: p.key, at: now, kind: 'solve', source: 'import', dated: false, grade: null, minutes: null })
      added.add(p.key)
    }
    store.setRatingHistory(platform, f.history)
    if (f.upsolve) {
      for (const p of f.upsolve) store.upsertProblem(p)
      store.cacheSet(`upsolve:${platform}`, f.upsolve)
    }
    if (f.failed) {
      const last: Record<string, number> = { ...store.cacheGet<Record<string, number>>(`failed:${platform}`) }
      for (const { problem, at } of f.failed) {
        store.upsertProblem(problem)
        last[problem.key] = Math.max(last[problem.key] ?? 0, at)
      }
      store.cacheSet(`failed:${platform}`, last)
    }
    if (f.contests) store.cacheSet(`contests:${platform}`, f.contests)
    // Until now rated picks assumed an average beginner; choose again with the real rating.
    if (f.state.rating != null && store.getSyncState(platform).rating == null) store.clearOpenDaily(dateKey())
    store.setSyncState(platform, { ...f.state, lastOk: now, error: null })
    return added.size
  })
}

const running = new Map<string, Promise<SyncResult>>()

/** Never throws; failures come back as a result and are kept in the platform's sync state. */
export function syncPlatform(ctx: SyncContext, platform: Platform): Promise<SyncResult> {
  const user = ctx.store.getSettings().usernames[platform].trim()
  const id = `${platform}:${user}`
  const existing = running.get(id)
  if (existing) return existing
  const job = run(ctx, platform, user).finally(() => running.delete(id))
  running.set(id, job)
  return job
}

async function run(ctx: SyncContext, platform: Platform, user: string): Promise<SyncResult> {
  if (!user) return { platform, ok: false, added: 0, message: 'No username set' }
  const changed = () => ctx.store.getSettings().usernames[platform].trim() !== user
  const stale = { platform, ok: false, added: 0, message: 'Username changed' }
  try {
    const fetched = await FETCH[platform](ctx, user)
    // The username may have changed while we were fetching; never save the old account's solves.
    if (changed()) return stale
    const added = save(ctx, platform, fetched)
    return { platform, ok: true, added, message: added ? `${added} new` : 'Up to date' }
  } catch (e) {
    if (changed()) return stale
    const message = (e as Error).message || 'Sync failed'
    ctx.store.setSyncState(platform, { error: message })
    return { platform, ok: false, added: 0, message: `${PLATFORM_LABEL[platform]}: ${message}` }
  }
}
