import type { Contest, Problem } from '../../shared/types'
import { getJson, htmlToText } from '../http'
import { topicForTags } from './topics'

async function gql<T = any>(query: string, variables: object = {}, session = ''): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Referer: 'https://leetcode.com/' }
  if (session) {
    headers.Cookie = `LEETCODE_SESSION=${session}; csrftoken=dsadesk`
    headers['x-csrftoken'] = 'dsadesk'
  }
  const res = await getJson('https://leetcode.com/graphql', { method: 'POST', headers, body: JSON.stringify({ query, variables }) })
  if (res.errors?.length) throw new Error(`LeetCode: ${res.errors[0].message}`)
  if (!res.data) throw new Error('LeetCode sent an empty reply')
  return res.data
}

const toProblem = (q: { titleSlug: string; title: string; difficulty: string; topicTags: { slug: string }[] }): Problem => ({
  key: `lc:${q.titleSlug}`,
  platform: 'leetcode',
  title: q.title,
  url: `https://leetcode.com/problems/${q.titleSlug}/`,
  difficulty: q.difficulty,
  rating: null,
  topic: topicForTags(q.topicTags.map((t) => t.slug)),
  guideNo: null
})

export async function fetchDaily(): Promise<Problem> {
  const d = await gql('query { activeDailyCodingChallengeQuestion { question { title titleSlug difficulty topicTags { slug } } } }')
  return toProblem(d.activeDailyCodingChallengeQuestion.question)
}

export async function fetchProfile(username: string) {
  const d = await gql(
    `query p($username: String!) {
      matchedUser(username: $username) { submitStatsGlobal { acSubmissionNum { difficulty count } } }
      userContestRanking(username: $username) { rating }
      userContestRankingHistory(username: $username) { attended rating contest { startTime } }
    }`,
    { username }
  )
  if (!d.matchedUser) throw new Error(`LeetCode user “${username}” not found`)
  return {
    solved: (d.matchedUser.submitStatsGlobal.acSubmissionNum.find((x: any) => x.difficulty === 'All')?.count ?? 0) as number,
    rating: d.userContestRanking ? Math.round(d.userContestRanking.rating) : null,
    history: (d.userContestRankingHistory ?? [])
      .filter((h: any) => h.attended)
      .map((h: any) => ({ t: h.contest.startTime * 1000, rating: Math.round(h.rating) })) as { t: number; rating: number }[]
  }
}

/** Public data: only about the 20 most recent accepted submissions, with their times. */
export async function fetchRecentAccepted(username: string): Promise<{ slug: string; title: string; at: number }[]> {
  const d = await gql(
    'query r($username: String!, $limit: Int!) { recentAcSubmissionList(username: $username, limit: $limit) { title titleSlug timestamp } }',
    { username, limit: 20 }
  )
  return (d.recentAcSubmissionList ?? []).map((s: any) => ({ slug: s.titleSlug, title: s.title, at: Number(s.timestamp) * 1000 }))
}

/** The account a session cookie belongs to, or null if the cookie has expired. */
export async function fetchSessionUser(session: string): Promise<string | null> {
  const d = await gql('query { userStatus { isSignedIn username } }', {}, session)
  return d.userStatus?.isSignedIn ? d.userStatus.username : null
}

/** With a session cookie: every problem the account has solved. LeetCode gives no dates here. */
export async function fetchAllSolved(session: string): Promise<Problem[]> {
  const out: Problem[] = []
  const limit = 100
  for (let skip = 0; ; skip += limit) {
    const d = await gql(
      `query l($categorySlug: String, $limit: Int, $skip: Int, $filters: QuestionListFilterInput) {
        list: questionList(categorySlug: $categorySlug, limit: $limit, skip: $skip, filters: $filters) {
          total: totalNum
          questions: data { titleSlug title difficulty status topicTags { slug } }
        }
      }`,
      { categorySlug: '', limit, skip, filters: { status: 'AC' } },
      session
    )
    for (const q of d.list.questions) if (q.status === 'ac') out.push(toProblem(q))
    if (!d.list.questions.length || skip + limit >= d.list.total) return out
  }
}

export async function fetchQuestion(slug: string): Promise<Problem | null> {
  const d = await gql('query q($titleSlug: String!) { question(titleSlug: $titleSlug) { title titleSlug difficulty topicTags { slug } } }', { titleSlug: slug })
  return d.question ? toProblem(d.question) : null
}

export async function fetchStatement(slug: string): Promise<string | null> {
  const d = await gql('query q($titleSlug: String!) { question(titleSlug: $titleSlug) { content } }', { titleSlug: slug })
  return d.question?.content ? htmlToText(d.question.content) : null
}

export async function fetchContests(): Promise<Contest[]> {
  const d = await gql('query { upcomingContests { title titleSlug startTime duration } }')
  return d.upcomingContests.map((c: any) => ({
    id: `lc:${c.titleSlug}`,
    platform: 'leetcode',
    name: c.title,
    url: `https://leetcode.com/contest/${c.titleSlug}`,
    start: c.startTime * 1000,
    durationMin: Math.round(c.duration / 60)
  }))
}
