import type { Contest, Problem } from '../../shared/types'
import { getJson, HttpError } from '../http'
import { difficultyForRating, topicForTags } from './topics'

export interface CfProblem {
  contestId?: number
  problemsetName?: string
  index: string
  name: string
  rating?: number
  tags: string[]
}
interface Submission {
  creationTimeSeconds: number
  verdict?: string
  problem: CfProblem
}

async function call<T>(method: string, params: Record<string, string | number> = {}): Promise<T> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))
  try {
    const res = await getJson(`https://codeforces.com/api/${method}?${qs}`, { timeoutMs: 60_000 })
    if (res.status !== 'OK') throw new Error(res.comment ?? 'request failed')
    return res.result
  } catch (e) {
    // Codeforces explains bad handles in the body of a 400.
    const comment = e instanceof HttpError && /"comment":"([^"]+)"/.exec(e.body)?.[1]
    throw new Error(`Codeforces: ${comment || (e as Error).message}`)
  }
}

export function toProblem(p: CfProblem): Problem {
  const url = !p.contestId
    ? `https://codeforces.com/problemsets/${p.problemsetName}/problem/99999/${p.index}`
    : p.contestId >= 100_000
      ? `https://codeforces.com/gym/${p.contestId}/problem/${p.index}`
      : `https://codeforces.com/problemset/problem/${p.contestId}/${p.index}`
  return {
    key: `cf:${p.contestId ?? p.problemsetName}${p.index}`,
    platform: 'codeforces',
    title: `${p.contestId ?? ''}${p.index}. ${p.name}`,
    url,
    difficulty: difficultyForRating(p.rating ?? null),
    rating: p.rating ?? null,
    topic: topicForTags(p.tags),
    guideNo: null
  }
}

export async function fetchUser(handle: string) {
  const [u] = await call<{ rating?: number; maxRating?: number }[]>('user.info', { handles: handle })
  return { rating: u.rating ?? null, maxRating: u.maxRating ?? null }
}

export async function fetchRatingHistory(handle: string) {
  const list = await call<{ contestId: number; ratingUpdateTimeSeconds: number; newRating: number }[]>('user.rating', { handle })
  return list.map((x) => ({ contestId: x.contestId, t: x.ratingUpdateTimeSeconds * 1000, rating: x.newRating }))
}

/** Accepted submissions since `sinceSec`, or all of them when null. Submissions arrive newest first. */
export async function fetchAccepted(handle: string, sinceSec: number | null): Promise<{ problem: Problem; at: number }[]> {
  const out: { problem: Problem; at: number }[] = []
  const count = sinceSec == null ? 10_000 : 200
  for (let from = 1; ; from += count) {
    const subs = await call<Submission[]>('user.status', { handle, from, count })
    for (const s of subs) {
      if (s.verdict === 'OK' && (sinceSec == null || s.creationTimeSeconds >= sinceSec)) {
        out.push({ problem: toProblem(s.problem), at: s.creationTimeSeconds * 1000 })
      }
    }
    if (subs.length < count || (sinceSec != null && subs.at(-1)!.creationTimeSeconds < sinceSec)) return out
  }
}

export async function fetchProblemset(): Promise<Problem[]> {
  const r = await call<{ problems: CfProblem[] }>('problemset.problems')
  return r.problems.filter((p) => p.contestId != null).map(toProblem)
}

export async function fetchContests(): Promise<Contest[]> {
  const list = await call<{ id: number; name: string; phase: string; startTimeSeconds?: number; durationSeconds: number }[]>('contest.list', { gym: 'false' })
  return list
    .filter((c) => c.phase === 'BEFORE' && c.startTimeSeconds)
    .map((c) => ({
      id: `cf:${c.id}`,
      platform: 'codeforces',
      name: c.name,
      url: `https://codeforces.com/contests/${c.id}`,
      start: c.startTimeSeconds! * 1000,
      durationMin: Math.round(c.durationSeconds / 60)
    }))
}
