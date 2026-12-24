import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getJson } from '../src/main/http'
import { syncPlatform } from '../src/main/sync'
import { parseUpcoming } from '../src/main/sync/atcoder'
import { syncSkillrack } from '../src/main/sync/skillrack'
import { dateKey } from '../src/shared/dates'
import { fastForward, names, newService, problem, solve, stubFetch, theGuide } from './helpers'

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'Date'], now: new Date(2026, 11, 21, 10) }))
afterEach(async () => {
  // Let the last request gap run out; the queues are shared by every test.
  await vi.runAllTimersAsync()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const now = () => Math.floor(Date.now() / 1000)

/** A LeetCode account with `total` solves, the newest of which are public. */
function leetcode(opts: { total: number; recent: string[]; all?: string[]; signedInAs?: string | null }) {
  return (_url: string, body: any) => {
    const q: string = body.query
    if (q.includes('matchedUser')) {
      return { body: { data: { matchedUser: { submitStatsGlobal: { acSubmissionNum: [{ difficulty: 'All', count: opts.total }] } }, userContestRanking: { rating: 1512.4 }, userContestRankingHistory: [] } } }
    }
    if (q.includes('recentAc')) return { body: { data: { recentAcSubmissionList: opts.recent.map((s, i) => ({ title: s, titleSlug: s, timestamp: String(now() - 3600 * (i + 1)) })) } } }
    if (q.includes('userStatus')) return { body: { data: { userStatus: { isSignedIn: !!opts.signedInAs, username: opts.signedInAs ?? '' } } } }
    if (q.includes('questionList')) {
      const all = opts.all ?? []
      return { body: { data: { list: { total: all.length, questions: all.slice(body.variables.skip, body.variables.skip + 100).map((s) => ({ titleSlug: s, title: s, difficulty: 'Easy', status: 'ac', topicTags: [] })) } } } }
    }
    return { body: { data: { question: { title: body.variables.titleSlug, titleSlug: body.variables.titleSlug, difficulty: 'Easy', topicTags: [{ slug: 'array' }] } } } }
  }
}

describe('LeetCode', () => {
  it('adding the cookie later brings in old solves without a streak spike or a flood of revisions', async () => {
    const service = newService()
    const { store } = service
    store.setSettings(names({ leetcode: 'me' }))
    const old = theGuide.problems.slice(0, 120).map((p) => p.slug)
    const opts = { total: 122, recent: ['new-a', 'new-b'], all: [...new Set([...old, 'new-a', 'new-b'])], signedInAs: 'Me' }
    stubFetch(leetcode(opts))

    expect((await fastForward(syncPlatform(service.syncContext, 'leetcode'))).added).toBe(2)
    expect(store.getSyncState('leetcode').warning).toMatch(/120 older solves/)
    expect(service.platforms()[0].solved).toBe(122)

    service.setSecret('leetcode', 'cookie')
    await fastForward(syncPlatform(service.syncContext, 'leetcode'))
    expect(store.solvedKeys().size).toBe(opts.all.length)
    expect(service.progress().doneToday).toBe(2)
    expect(store.cards()).toHaveLength(0)
  })

  it.each([
    [null, /expired/],
    ['someone', /belongs to “someone”/]
  ])('warns when the cookie is signed in as %s, and saves nothing from it', async (signedInAs, message) => {
    const service = newService()
    service.store.setSettings(names({ leetcode: 'me' }))
    service.setSecret('leetcode', 'cookie')
    stubFetch(leetcode({ total: 50, recent: [], all: ['x'], signedInAs }))
    const r = await fastForward(syncPlatform(service.syncContext, 'leetcode'))
    expect(r.ok).toBe(true)
    expect(service.store.getSyncState('leetcode').warning).toMatch(message)
    expect(service.store.solvedKeys().size).toBe(0)
  })

  it('puts dated sheet solves into the revision queue', async () => {
    const service = newService()
    service.store.setSettings(names({ leetcode: 'me' }))
    stubFetch(leetcode({ total: 1, recent: [theGuide.problems[0].slug] }))
    await fastForward(syncPlatform(service.syncContext, 'leetcode'))
    expect(service.revisions()).toHaveLength(1)
  })
})

const cfReply = (subs: object[]) => (url: string) => ({
  body: {
    status: 'OK',
    result: url.includes('user.info') ? [{ rating: 1200, maxRating: 1300 }]
      : url.includes('user.rating') ? [{ contestId: 1, ratingUpdateTimeSeconds: 1, newRating: 1200 }]
      : url.includes('problemset') ? { problems: [{ contestId: 1, index: 'A', name: 'A', rating: 800, tags: [] }, { contestId: 1, index: 'B', name: 'B', rating: 1400, tags: [] }, { contestId: 1, index: 'F', name: 'F', rating: 2800, tags: [] }] }
      : subs
  }
})
const submission = (index: string, at: number, verdict = 'OK') => ({ creationTimeSeconds: at, verdict, problem: { contestId: 1, index, name: index, rating: 800, tags: ['dp'] } })

describe('Codeforces', () => {
  it('records re-solves, picks up late submissions and lists contest problems to finish', async () => {
    const service = newService()
    const { store } = service
    store.setSettings(names({ codeforces: 'me' }))
    stubFetch(cfReply([submission('A', now() - 100), submission('C', now() - 200, 'WRONG_ANSWER')]))
    expect((await fastForward(syncPlatform(service.syncContext, 'codeforces'))).added).toBe(1)
    expect(service.upsolve().map((p) => p.key)).toEqual(['cf:1B'])
    expect(service.problem('cf:1B').problem.rating).toBe(1400)

    // D was submitted before A but only published now; A was solved again.
    stubFetch(cfReply([submission('A', now() - 5), submission('D', now() - 5000)]))
    expect((await fastForward(syncPlatform(service.syncContext, 'codeforces'))).added).toBe(1)
    expect(store.events().filter((e) => e.key === 'cf:1A')).toHaveLength(2)
  })

  it('reads old failures once after an update, and finds unrated contests to finish', async () => {
    const service = newService()
    const { store } = service
    store.setSettings(names({ codeforces: 'me' }))
    store.setSyncState('codeforces', { cursor: now() })
    const old = now() - 30 * 86_400
    const inContest = { author: { participantType: 'OUT_OF_COMPETITION' } }
    const reply = (subs: object[]) => (url: string) => (/user\.(info|rating)/.test(url) ? { body: { status: 'OK', result: url.includes('info') ? [{}] : [] } } : cfReply(subs)(url))
    const sync = () => fastForward(syncPlatform(service.syncContext, 'codeforces'))
    stubFetch(reply([
      { ...submission('A', old, 'WRONG_ANSWER'), ...inContest },
      submission('G', old, 'COMPILATION_ERROR'),
      submission('H', old)
    ]))
    // H is an old solve the user may have removed, so reading the history again must not bring it back.
    expect(await sync()).toMatchObject({ ok: true, added: 0 })
    expect(store.cacheGet('failed:codeforces')).toEqual({ 'cf:1A': old * 1000 })
    expect(service.progress().streak).toBe(0)
    expect(service.upsolve().map((p) => p.key)).toEqual(['cf:1A'])

    const calls = stubFetch(reply([]))
    await sync()
    expect(calls.find((c) => c.url.includes('user.status'))!.url).toContain('count=200')
    expect(service.upsolve().map((p) => p.key)).toEqual(['cf:1A'])
    service.setSettings(names({ codeforces: 'new' }))
    expect(store.cacheGet('failed:codeforces')).toBeNull()
    expect(store.cacheGet('contests:codeforces')).toBeNull()
  })

  it('chooses rated picks again once the real rating is known', async () => {
    const service = newService()
    service.store.setSettings(names({ codeforces: 'me' }))
    service.store.cacheSet('cf-problemset', [800, 1000, 1300].flatMap((rating) => Array.from({ length: 6 }, (_, i) => problem(`cf:${rating}${'ABCDEF'[i]}`, { rating }))))
    const rated = () => service.today().picks.find((p) => p.kind === 'rated')!.problem.rating
    expect(rated()).toBe(1000)
    stubFetch(cfReply([]))
    await fastForward(syncPlatform(service.syncContext, 'codeforces'))
    expect(rated()).toBe(1300)
  })

  it('shows the reason for a bad handle and does not retry it', async () => {
    const service = newService()
    service.store.setSettings(names({ codeforces: 'nobody' }))
    const calls = stubFetch(() => ({ status: 400, body: '{"status":"FAILED","comment":"handles: User with handle nobody not found"}' }))
    expect(await fastForward(syncPlatform(service.syncContext, 'codeforces'))).toMatchObject({ ok: false })
    expect(service.store.getSyncState('codeforces').error).toContain('nobody not found')
    expect(calls).toHaveLength(1)
  })
})

describe('changing a username', () => {
  it('drops the old account’s solves and revisions but keeps manual ones', () => {
    const service = newService()
    const { store } = service
    store.setSettings(names({ codeforces: 'old' }))
    store.upsertProblem(problem('cf:1A'))
    store.upsertProblem(problem('cf:2A'))
    store.addEvent({ key: 'cf:1A', at: 1, kind: 'solve', source: 'sync', dated: true, grade: null, minutes: null })
    service.record('cf:1A', 'review', 3, null)
    service.record('cf:2A', 'solve', 3, null)
    service.setSettings(names({ codeforces: 'new' }))
    expect([...store.solvedKeys()]).toEqual(['cf:2A'])
    expect(store.cards().map((c) => c.key)).toEqual(['cf:2A'])
  })

  it('throws away a sync that was still running for the old account', async () => {
    const service = newService()
    service.store.setSettings(names({ codeforces: 'old' }))
    stubFetch(cfReply([submission('A', now() - 100)]))
    const running = syncPlatform(service.syncContext, 'codeforces')
    service.setSettings(names({ codeforces: 'new' }))
    expect(await fastForward(running)).toMatchObject({ ok: false, message: 'Username changed' })
    expect(service.store.solvedKeys().size).toBe(0)
    expect(service.store.getSyncState('codeforces').lastOk).toBeNull()
  })
})

describe('GeeksforGeeks', () => {
  const reply = (slugs: string[]) => () => ({ body: { status: 'success', result: { Easy: Object.fromEntries(slugs.map((s, i) => [i, { slug: s, pname: s }])) } } })
  it('dates new solves only when the last sync was within a day', async () => {
    const service = newService()
    service.store.setSettings(names({ gfg: 'me' }))
    const sync = () => fastForward(syncPlatform(service.syncContext, 'gfg'))
    stubFetch(reply(['a']))
    await sync()
    expect(service.progress().doneToday).toBe(0)
    stubFetch(reply(['a', 'b']))
    await sync()
    expect(service.progress().doneToday).toBe(1)
    vi.setSystemTime(Date.now() + 5 * 86_400_000)
    stubFetch(reply(['a', 'b', 'c']))
    await sync()
    expect(service.progress().doneToday).toBe(0)
    expect(service.store.solvedKeys().size).toBe(3)
  })
})

describe('SkillRack', () => {
  const link = 'https://www.skillrack.com/faces/resume.xhtml?id=12&key=abc'
  const page = (solved: number) =>
    [['RANK', 900], ['LEVEL', '0/10'], ['BRONZE', 7], ['PROGRAMS SOLVED', solved], ['CODE TRACK', 30]]
      .map(([label, n]) => `<div class="statistic"><div class="value">\n <i class="ui code"></i>${n}\n </div>\n <div class="label">\n ${label}\n </div></div>`)
      .join('')
  const sync = (service: ReturnType<typeof newService>, body: string) => {
    stubFetch(() => ({ body }))
    return fastForward(syncSkillrack(service.syncContext))
  }

  it('starts from the current total, then counts new solves on the day they are seen', async () => {
    const service = newService()
    const { store } = service
    service.setSecret('skillrack', `${link}#`)
    expect(await sync(service, page(40))).toMatchObject({ ok: true, added: 0 })
    expect(service.progress()).toMatchObject({ doneToday: 0, streak: 0 })
    expect(await sync(service, page(43))).toMatchObject({ added: 3 })
    // A page that briefly shows too few must not count the same solves again.
    await sync(service, page(0))
    expect(await sync(service, page(45))).toMatchObject({ added: 2 })
    solve(store, 'lc:a')
    expect(service.progress()).toMatchObject({ doneToday: 6, streak: 1 })
    expect(store.skillrackDays()).toMatchObject([{ day: dateKey(), solved: 5 }])
    expect(service.skillrack()!.totals).toEqual({ solved: 45, rank: 900, bronze: 7, codeTrack: 30, codeTest: null, codeTutor: null })
  })

  it('reports a page it can’t read and keeps the last totals', async () => {
    const service = newService()
    service.setSecret('skillrack', link)
    await sync(service, page(40))
    expect(await sync(service, '<html>Login</html>')).toMatchObject({ ok: false, message: expect.stringContaining('couldn’t read your profile') })
    expect(service.skillrack()).toMatchObject({ error: expect.any(String), totals: { solved: 40 } })
  })

  it('keeps history for a new key, clears it for another profile, and refuses other links', async () => {
    const service = newService()
    service.setSecret('skillrack', link)
    await sync(service, page(40))
    await sync(service, page(41))
    service.setSecret('skillrack', 'https://www.skillrack.com/profile/12/newkey')
    expect(service.store.skillrackDays()).toHaveLength(1)
    for (const bad of ['https://evil.example/faces/resume.xhtml?id=12&key=abc', 'https://www.skillrack.com/faces/resume.xhtml', 'hello']) {
      expect(() => service.setSecret('skillrack', bad)).toThrow(/isn’t a SkillRack profile link/)
    }
    const running = sync(service, page(50))
    service.setSecret('skillrack', link.replace('12', '13'))
    expect(await running).toMatchObject({ ok: false, message: 'SkillRack link changed' })
    expect(service.store.skillrackDays()).toHaveLength(0)
    expect(service.skillrack()).toMatchObject({ lastOk: null, totals: null })
  })
})

describe('AtCoder', () => {
  it('pages through submissions and reads the schedule', async () => {
    const service = newService()
    service.store.setSettings(names({ atcoder: 'me' }))
    const page = Array.from({ length: 500 }, (_, i) => ({ epoch_second: 1000 + i, problem_id: `abc${i}_a`, contest_id: `abc${i}`, result: i % 2 ? 'AC' : 'WA' }))
    stubFetch((url) => ({
      body: url.includes('problems.json') ? [{ id: 'abc1_a', contest_id: 'abc1', title: 'One' }]
        : url.includes('problem-models') ? { abc1_a: { difficulty: -200 } }
        : url.includes('history') ? []
        : url.endsWith('from_second=0') ? page
        : [
          { epoch_second: 5000, problem_id: 'abc900_a', contest_id: 'abc900', result: 'AC' },
          { epoch_second: 5001, problem_id: 'abc1_a', contest_id: 'adt_all_1', result: 'AC' },
          { epoch_second: 5002, problem_id: 'abc1_a', contest_id: 'abc1', result: 'WA' }
        ]
    }))
    const r = await fastForward(syncPlatform(service.syncContext, 'atcoder'))
    expect(r.added).toBe(251)
    expect(Object.keys(service.store.cacheGet('failed:atcoder')!)).toHaveLength(251)
    expect(service.store.getProblem('ac:abc1_a')).toMatchObject({ title: 'One', difficulty: 'Easy', url: 'https://atcoder.jp/contests/adt_all_1/tasks/abc1_a' })

    // kenkoooo can publish an old submission long after newer ones.
    page[0].result = 'AC'
    expect(await fastForward(syncPlatform(service.syncContext, 'atcoder'))).toMatchObject({ added: 1 })
    expect(service.store.log().some((e) => e.key === 'ac:abc0_a')).toBe(true)

    const row = '<tr><td><time class="fixtime">2026-12-26 21:00:00+0900</time></td><td><a href="/contests/abc500">Beginner &amp; Co</a></td><td class="text-center">01:40</td></tr>'
    expect(parseUpcoming(`<div id="contest-table-upcoming"><table><tr><th></th></tr>${row}</table></div>`)).toEqual([
      { id: 'ac:abc500', platform: 'atcoder', name: 'Beginner & Co', url: 'https://atcoder.jp/contests/abc500', start: Date.parse('2026-12-26T12:00:00Z'), durationMin: 100 }
    ])
  })
})

describe('requests', () => {
  it('keeps parallel requests to one host apart', async () => {
    const calls = stubFetch(() => ({ body: {} }))
    await fastForward(Promise.all([1, 2, 3].map((i) => getJson(`https://codeforces.com/api/${i}`))))
    expect(calls[1].at - calls[0].at).toBeGreaterThanOrEqual(2100)
    expect(calls[2].at - calls[1].at).toBeGreaterThanOrEqual(2100)
  })
  it('retries server errors, then gives up', async () => {
    let n = 0
    stubFetch(() => (++n < 3 ? { status: 503, body: '' } : { body: { ok: 1 } }))
    expect(await fastForward(getJson('https://a.example/x'))).toEqual({ ok: 1 })
    stubFetch(() => ({ status: 503, body: '' }))
    await expect(fastForward(getJson('https://b.example/x'))).rejects.toThrow('responded 503')
  })
})
