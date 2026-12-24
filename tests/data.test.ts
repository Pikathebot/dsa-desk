import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'
import { buildSystem, callGemini, friendlyError } from '../src/main/ai'
import { autoBackup, exportBackup, restoreBackup } from '../src/main/backup'
import { Store } from '../src/main/db'
import { cardFromLadder, schedule } from '../src/main/engine/revision'
import { HttpError } from '../src/main/http'
import { importLegacy } from '../src/main/legacy'
import { splitMath } from '../src/shared/math'
import { DAY_MS, dateKey } from '../src/shared/dates'
import { newService, newStore, problem, solve, tempDir } from './helpers'

/** The first version's schema, with one of everything that matters. */
function oldDatabase(file: string) {
  const db = new DatabaseSync(file)
  db.exec(`
    create table problems (key text primary key, platform text, title text, url text, difficulty text, rating integer, topic text, guide_no integer);
    create table solves (id integer primary key, problem_key text unique, solved_at integer, source text, time_taken_min integer, confidence integer);
    create table revisions (problem_key text primary key, due_at integer, interval_days integer, reps integer);
    create table mistakes (id integer primary key, problem_key text, title text, mistake text, why text, insight text, pattern text, avoid text, created_at integer);
    create table settings (key text primary key, value text);
    insert into problems values ('lc:a','leetcode','A','https://leetcode.com/problems/a/','Easy',null,'Graphs',null), ('lc:b','leetcode','B','https://leetcode.com/problems/b/','Hard',null,null,null), ('lc:c','leetcode','C','https://leetcode.com/problems/c/','Easy',null,null,null);
    insert into solves values (1,'lc:a',1700000000000,'manual',25,3), (2,'lc:b',1700000000000,'import',null,null), (3,'lc:c',1700000500123,'sync',null,null);
    insert into revisions values ('lc:a',1800000000000,14,3), ('lc:orphan',1800000000000,1,0), ('lc:c',1700086400000,1,0);
    insert into mistakes values (1,'lc:a','A','off by one','rushed','','','slow down',1700000000000);
    insert into settings values ('dailyGoal','4'), ('usernames','{"leetcode":"me","codeforces":"","atcoder":"","gfg":""}'), ('lcSession','"SECRETCOOKIE"'), ('secret:geminiKey','enc:zzz');
  `)
  db.close()
}

describe('import from the first version', () => {
  it('copies everything once, leaves secrets behind and never changes the original', () => {
    const dir = tempDir()
    const file = join(dir, 'dsa-desk.db')
    oldDatabase(file)
    const before = readFileSync(file)
    const store = newStore(join(dir, 'new.db'))
    for (let i = 0; i < 2; i++) expect(importLegacy(store, file)).toEqual({ solves: 3, revisions: 1, mistakes: 1 })

    expect(store.events()).toHaveLength(3)
    expect(store.events().filter((e) => e.dated).map((e) => e.key)).toEqual(['lc:a'])
    expect(store.activeDays()).toHaveLength(1)
    expect(store.cards().map((c) => c.key)).toEqual(['lc:a'])
    expect(store.listMistakes()).toHaveLength(1)
    expect(store.getSettings()).toMatchObject({ dailyGoal: 4, usernames: { leetcode: 'me' } })
    expect(store.allSecrets()).toEqual([])
    store.db.exec('pragma wal_checkpoint(truncate)')
    expect(readFileSync(store.file).includes('SECRETCOOKIE')).toBe(false)
    expect(readFileSync(file).equals(before)).toBe(true)
    expect(readdirSync(dir).filter((f) => f.startsWith('dsa-desk'))).toEqual(['dsa-desk.db'])
    store.close()
  })
  it('says so when there is nothing to import', () => {
    expect(() => importLegacy(newStore(), join(tempDir(), 'none.db'))).toThrow(/No data from the first version/)
  })
})

describe('revision scheduling', () => {
  const t0 = new Date(2026, 0, 1, 12).getTime()
  const days = (due: number, from: number) => Math.round((due - new Date(from).setHours(0, 0, 0, 0)) / DAY_MS)
  it('waits longer after better answers, and comes back soon after forgetting', () => {
    const first = ([1, 2, 3, 4] as const).map((g) => days(schedule('k', null, g, t0).due, t0))
    expect(first).toEqual([...first].sort((a, b) => a - b))
    expect(first[0]).toBe(1)
    let card = schedule('k', null, 3, t0)
    let now = t0
    let last = 0
    for (let i = 0; i < 4; i++) {
      now = card.due + 12 * 3_600_000
      card = schedule('k', card, 3, now)
      expect(days(card.due, now)).toBeGreaterThan(Math.min(last, 89))
      last = days(card.due, now)
    }
    now = card.due + 12 * 3_600_000
    expect(days(schedule('k', card, 1, now).due, now)).toBeLessThan(last)
  })
  it('continues from the old app’s interval', () => {
    const due = t0 + 14 * DAY_MS
    expect(days(schedule('k', cardFromLadder('k', due, 14, 3), 3, due).due, due)).toBeGreaterThan(14)
  })
})

describe('backup', () => {
  it('restores everything, keeps current keys and saves the replaced data', () => {
    const dir = tempDir()
    const service = newService(newStore(join(dir, 'live.db')))
    const { store } = service
    service.setSecret('gemini', 'my-key')
    solve(store, 'lc:kept')
    store.setNote('lc:kept', { note: 'n', solution: 's', language: 'cpp' })
    const file = join(dir, 'backup.db')
    exportBackup(store, file)
    expect(readFileSync(file).includes(store.getSecret('gemini')!)).toBe(false)

    solve(store, 'lc:after')
    const safety = restoreBackup(store, file, join(dir, 'backups'))
    expect([...store.solvedKeys()]).toEqual(['lc:kept'])
    expect(store.getNote('lc:kept').note).toBe('n')
    expect(service.secret('gemini')).toBe('my-key')
    restoreBackup(store, safety, join(dir, 'backups'))
    expect(store.solvedKeys().has('lc:after')).toBe(true)
    store.close()
  })
  it('refuses other files and leaves the data alone', () => {
    const dir = tempDir()
    const store = newStore(join(dir, 'live.db'))
    solve(store, 'lc:kept')
    writeFileSync(join(dir, 'junk.db'), 'not a database at all')
    oldDatabase(join(dir, 'other.db'))
    for (const f of ['junk.db', 'other.db']) expect(() => restoreBackup(store, join(dir, f), dir)).toThrow(/isn’t a DSA Desk backup/)
    expect(store.solvedKeys().size).toBe(1)
    store.close()
  })
  it('keeps one backup a day and only the last ten', () => {
    const dir = tempDir()
    const store = newStore(join(dir, 'live.db'))
    for (let d = 1; d <= 12; d++) autoBackup(store, join(dir, 'b'), `2026-01-${String(d).padStart(2, '0')}`)
    autoBackup(store, join(dir, 'b'), '2026-01-12')
    const files = readdirSync(join(dir, 'b')).sort()
    expect(files).toHaveLength(10)
    expect(files[0]).toBe('dsa-desk-2026-01-03.db')
    store.close()
  })
})

describe('storage', () => {
  it('encrypts keys, and refuses data from a newer version', () => {
    const file = join(tempDir(), 'x.db')
    const service = newService(newStore(file))
    service.setSecret('leetcode', 'plain-cookie')
    expect(service.store.getSecret('leetcode')).not.toContain('plain-cookie')
    service.store.close()
    const db = new DatabaseSync(file)
    db.exec('pragma user_version = 99')
    db.close()
    expect(() => new Store(file)).toThrow(/newer version/)
  })
  it('edits mistakes and undoes a solve without losing notes', () => {
    const service = newService()
    const { store } = service
    const m = { problemKey: null, title: 'T', mistake: 'a', why: '', insight: '', pattern: '', avoid: '' }
    store.saveMistake(null, m)
    store.saveMistake(store.listMistakes()[0].id, { ...m, mistake: 'b' })
    expect(store.listMistakes()).toMatchObject([{ mistake: 'b' }])
    store.upsertProblem(problem('cf:1A'))
    store.setNote('cf:1A', { note: 'keep', solution: '', language: '' })
    service.record('cf:1A', 'solve', 3, null)
    store.removeSolves('cf:1A')
    expect(store.solvedKeys().size + store.cards().length).toBe(0)
    expect(store.getNote('cf:1A').note).toBe('keep')
  })
})

it('logs each day’s solves and revisions, newest first', () => {
  const store = newStore()
  const at = new Date(2026, 0, 5, 9).getTime()
  const hour = 3_600_000
  solve(store, 'lc:a', at)
  store.addEvent({ key: 'lc:a', at: at + hour, kind: 'solve', source: 'manual', dated: true, grade: 3, minutes: 20 })
  store.addEvent({ key: 'lc:a', at: at + 2 * hour, kind: 'review', source: 'manual', dated: true, grade: 3, minutes: null })
  solve(store, 'cf:b', at + DAY_MS)
  solve(store, 'lc:undated', at, false)
  expect(store.log().map((e) => [e.day, e.key, e.kind, e.source, e.at, e.minutes])).toEqual([
    ['2026-01-06', 'cf:b', 'solve', 'sync', at + DAY_MS, null],
    ['2026-01-05', 'lc:a', 'review', 'manual', at + 2 * hour, null],
    ['2026-01-05', 'lc:a', 'solve', 'sync', at, 20]
  ])
})

describe('practice', () => {
  it('times a problem across pauses and clears the timer once it is recorded', () => {
    const service = newService()
    const key = service.problems()[0].key
    service.startTimer(key)
    service.pauseTimer()
    expect(service.timer()).toMatchObject({ key, startedAt: null })
    service.startTimer(key)
    expect(service.timer()!.startedAt).not.toBeNull()
    service.record(key, 'solve', 3, 5)
    expect(service.timer()).toBeNull()
  })
  it('scores a mock interview by what was solved during it', () => {
    const service = newService()
    service.startMock({ set: 1 }, 45)
    expect(() => service.startMock({ set: 2 }, 45)).toThrow(/current mock/)
    const active = service.mocks().active!
    service.record(active.problems[0].key, 'solve', 3, null)
    service.store.finishMock(active.id, Date.now())
    expect(service.mocks().past[0].problems.map((p) => p.solved)).toEqual([true, false, false])
    service.startMock({ company: service.companies()[0] }, 60)
    expect(service.mocks().active!.problems).toHaveLength(3)
  })
})

describe('AI tutor', () => {
  it('gives the model the statement and relevant mistakes', () => {
    const text = buildSystem({
      problem: problem('lc:a'), statement: 'x'.repeat(9000), details: { pattern: 'Two pointers' },
      mistakes: [{ id: 1, problemKey: null, title: 'Old one', mistake: 'off by one', why: 'rushed', insight: '', pattern: '', avoid: '', createdAt: 0 }]
    })
    expect(text).toContain('Old one: off by one; because rushed')
    expect(text).not.toContain('x'.repeat(8001))
  })
  it('streams the answer, even when an event is split between pieces', async () => {
    const event = (text: string, finishReason?: string) => `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason }] })}\r\n\r\n`
    const reply = (body: string) => {
      const bytes = new TextEncoder().encode(body)
      // Seven bytes at a time also splits the multi-byte character.
      const stream = new ReadableStream({
        start(c) {
          for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7))
          c.close()
        }
      })
      vi.stubGlobal('fetch', async () => new Response(stream))
    }
    const seen: string[] = []
    reply(event('O(n) — ') + event('one pass', 'STOP'))
    expect(await callGemini('k', 'm', 's', [], 'q', (t) => seen.push(t))).toBe('O(n) — one pass')
    expect(seen).toEqual(['O(n) — ', 'O(n) — one pass'])
    reply(event('half'))
    await expect(callGemini('k', 'm', 's', [], 'q')).rejects.toThrow(/cut off/)
    vi.unstubAllGlobals()
  })
  it('finds the LaTeX in an answer', () => {
    expect(splitMath('cells $\\ge k$, so \\(a_i\\) and $$x^2$$')).toEqual([
      { text: 'cells ' }, { text: '\\ge k', display: false }, { text: ', so ' }, { text: 'a_i', display: false }, { text: ' and ' }, { text: 'x^2', display: true }
    ])
    expect(splitMath('it costs $5 and $10, run `echo $A$B`')).toEqual([{ text: 'it costs $5 and $10, run `echo $A$B`' }])
  })
  it('explains errors accurately', () => {
    expect(friendlyError(new HttpError('', 400, '{"error":{"message":"API key not valid"}}'), 'm')).toMatch(/rejected the key/)
    expect(friendlyError(new HttpError('', 400, '{"error":{"message":"Too long"}}'), 'm')).toMatch(/Too long/)
    expect(friendlyError(new HttpError('', 404), 'm')).toMatch(/no model called “m”/)
    expect(friendlyError(new Error('x'), 'm')).toMatch(/internet/)
  })
})

it('ranks what is left for each target company', () => {
  const service = newService()
  expect(service.companyPrep()).toHaveLength(4)
  service.setSettings({ targetCompanies: [service.companies()[0]] })
  const [before] = service.companyPrep()
  service.record(before.next[0].key, 'solve', 3, null)
  const [after] = service.companyPrep()
  expect(after.solved).toBe(before.solved + 1)
  expect(after.next.map((p) => p.key)).not.toContain(before.next[0].key)
})

it('summarises stats for a new user without failing', () => {
  const s = newService().stats()
  expect(s.heatmap).toHaveLength(364)
  expect(s.heatmap.at(-1)!.day).toBe(dateKey())
  expect(s.remembered).toBeNull()
})
