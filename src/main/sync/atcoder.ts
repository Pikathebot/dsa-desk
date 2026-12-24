import type { Contest, Problem } from '../../shared/types'
import { decodeEntities, getJson, htmlToText, request } from '../http'
import { difficultyForRating } from './topics'

const KENKOOOO = 'https://kenkoooo.com/atcoder'
const FAILED = new Set(['WA', 'TLE', 'MLE', 'RE', 'OLE', 'QLE'])
interface Submission {
  epoch_second: number
  problem_id: string
  contest_id: string
  result: string
}

const taskUrl = (contest: string, id: string) => `https://atcoder.jp/contests/${contest}/tasks/${id}`

/** kenkoooo shows difficulties below 400 on a compressed scale; do the same so easy problems don't go negative. */
export function clipDifficulty(d: number): number {
  return Math.round(d >= 400 ? d : 400 / Math.exp(1 - d / 400))
}

export async function fetchProblemset(): Promise<Problem[]> {
  const problems = await getJson<{ id: string; contest_id: string; title: string }[]>(`${KENKOOOO}/resources/problems.json`, { timeoutMs: 60_000 })
  const models = await getJson<Record<string, { difficulty?: number }>>(`${KENKOOOO}/resources/problem-models.json`, { timeoutMs: 60_000 })
  return problems.map((p) => {
    const d = models[p.id]?.difficulty
    const rating = d == null ? null : clipDifficulty(d)
    return {
      key: `ac:${p.id}`,
      platform: 'atcoder',
      title: p.title,
      url: taskUrl(p.contest_id, p.id),
      difficulty: difficultyForRating(rating),
      rating,
      topic: null,
      guideNo: null
    }
  })
}

/** Always the whole history: kenkoooo can publish submissions more than a week late, so no look-back is safe. */
export async function fetchSubmissions(user: string, byKey: Map<string, Problem>) {
  const accepted: { problem: Problem; at: number }[] = []
  const failed: { problem: Problem; at: number }[] = []
  let from = 0
  let lastSec = 0
  for (;;) {
    const subs = await getJson<Submission[]>(`${KENKOOOO}/atcoder-api/v3/user/submissions?user=${encodeURIComponent(user)}&from_second=${from}`, { timeoutMs: 60_000 })
    for (const s of subs) {
      lastSec = Math.max(lastSec, s.epoch_second)
      const list = s.result === 'AC' ? accepted : FAILED.has(s.result) ? failed : null
      if (!list) continue
      const key = `ac:${s.problem_id}`
      const known = byKey.get(key) ?? { key, platform: 'atcoder', title: s.problem_id, difficulty: null, rating: null, topic: null, guideNo: null }
      list.push({
        problem: { ...known, url: taskUrl(s.contest_id, s.problem_id) },
        at: s.epoch_second * 1000
      })
    }
    if (subs.length < 500) {
      // AtCoder shows your verdicts per contest and Daily Training reuses old problems: link to where it was solved, else tried.
      const urls = new Map([...failed, ...accepted].map((x) => [x.problem.key, x.problem.url]))
      for (const x of [...accepted, ...failed]) x.problem.url = urls.get(x.problem.key)!
      return { accepted, failed }
    }
    from = lastSec + 1
  }
}

export async function fetchRatingHistory(user: string) {
  const list = await getJson<{ IsRated: boolean; EndTime: string; NewRating: number; ContestScreenName: string }[]>(
    `https://atcoder.jp/users/${encodeURIComponent(user)}/history/json`
  )
  return list.map((x) => ({ contest: x.ContestScreenName.split('.')[0], rated: x.IsRated, t: Date.parse(x.EndTime), rating: x.NewRating }))
}

/** AtCoder only publishes its schedule as an HTML table. */
export function parseUpcoming(html: string): Contest[] {
  const at = html.indexOf('id="contest-table-upcoming"')
  if (at < 0) return []
  const out: Contest[] = []
  for (const row of html.slice(at, html.indexOf('</table>', at)).split('<tr>').slice(1)) {
    const time = /<time[^>]*>(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)([+-]\d\d)(\d\d)<\/time>/.exec(row)
    const link = /<a href="\/contests\/([^"]+)">([^<]+)<\/a>/.exec(row)
    const dur = /<td class="text-center">(\d+):(\d\d)<\/td>/.exec(row)
    if (!time || !link || !dur) continue
    out.push({
      id: `ac:${link[1]}`,
      platform: 'atcoder',
      name: decodeEntities(link[2]).trim(),
      url: `https://atcoder.jp/contests/${link[1]}`,
      start: Date.parse(`${time[1]}T${time[2]}${time[3]}:${time[4]}`),
      durationMin: Number(dur[1]) * 60 + Number(dur[2])
    })
  }
  return out
}
export async function fetchContests(): Promise<Contest[]> {
  return parseUpcoming(await request('https://atcoder.jp/contests/?lang=en'))
}

export async function fetchStatement(url: string): Promise<string | null> {
  const html = await request(`${url}?lang=en`)
  const at = html.indexOf('<span class="lang-en">')
  if (at < 0) return null
  const end = html.indexOf('id="custom-invocation"', at)
  return htmlToText(html.slice(at, end < 0 ? at + 20_000 : end))
}
