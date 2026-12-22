import type { Contest, Problem } from '../../shared/types'
import { getJson } from '../http'
import { topicForTags } from './topics'

const API = 'https://practiceapi.geeksforgeeks.org/api'

export async function fetchDaily(): Promise<Problem> {
  const p = await getJson(`${API}/vr/problems-of-day/problem/today/`)
  return {
    key: `gfg:${/\/problems\/([^/]+)/.exec(p.problem_url)?.[1] ?? p.problem_name}`,
    platform: 'gfg',
    title: p.problem_name,
    url: p.problem_url,
    difficulty: p.difficulty,
    rating: null,
    topic: topicForTags((p.tags?.topic_tags ?? []).map((t: string) => t.toLowerCase().replace(/\s+/g, '-'))),
    guideNo: null
  }
}

/** Every problem the user has solved. GeeksforGeeks gives no dates. */
export async function fetchSolved(handle: string): Promise<Problem[]> {
  const r = await getJson(`${API}/v1/user/problems/submissions/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ handle, requestType: '', year: '', month: '' })
  })
  if (r.status !== 'success') throw new Error(`GeeksforGeeks: ${r.message ?? 'user not found'}`)
  return Object.entries<Record<string, { slug: string; pname: string }>>(r.result ?? {}).flatMap(([difficulty, problems]) =>
    Object.values(problems).map((p) => ({
      key: `gfg:${p.slug}`,
      platform: 'gfg' as const,
      title: p.pname,
      url: `https://www.geeksforgeeks.org/problems/${p.slug}/1`,
      difficulty: difficulty[0].toUpperCase() + difficulty.slice(1).toLowerCase(),
      rating: null,
      topic: null,
      guideNo: null
    }))
  )
}

/** Event times are India time without an offset. */
const ist = (t: string) => Date.parse(`${t}+05:30`)

export async function fetchContests(): Promise<Contest[]> {
  const r = await getJson(`${API}/vr/events/?page_number=1&sub_type=all&type=contest`)
  return (r.results?.upcoming ?? []).map((e: any) => ({
    id: `gfg:${e.slug}`,
    platform: 'gfg',
    name: e.name,
    url: `https://www.geeksforgeeks.org/contest/${e.slug}`,
    start: ist(e.start_time),
    durationMin: Math.round((ist(e.end_time) - ist(e.start_time)) / 60_000)
  }))
}
