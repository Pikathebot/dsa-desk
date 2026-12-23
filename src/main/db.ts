import { DatabaseSync } from 'node:sqlite'
import {
  PREFIX,
  type Activity,
  type EventKind,
  type EventSource,
  type Mistake,
  type MistakeInput,
  type Mock,
  type Note,
  type Platform,
  type Problem,
  type Settings,
  type SkillrackTotals,
  type SyncState
} from '../shared/types'
import { DAY_MS } from '../shared/dates'

/** One entry per schema version. Never edit a released entry; append a new one. */
export const MIGRATIONS = [
  `
create table problems (
  key text primary key, platform text not null, title text not null, url text not null,
  difficulty text, rating integer, topic text, guide_no integer
);
create table events (
  id integer primary key, problem_key text not null, at integer not null,
  kind text not null, source text not null, dated integer not null, grade integer, minutes integer,
  unique (problem_key, kind, at)
);
create index events_at on events (at);
create table cards (problem_key text primary key, due integer not null, card text not null);
create index cards_due on cards (due);
create table mistakes (
  id integer primary key, problem_key text, title text not null, mistake text not null, why text not null,
  insight text not null, pattern text not null, avoid text not null, created_at integer not null
);
create table notes (problem_key text primary key, note text not null, solution text not null, language text not null);
create table chats (problem_key text primary key, messages text not null);
create table daily (
  id integer primary key, date text not null, problem_key text not null, kind text not null,
  reasons text not null, status text not null, unique (date, problem_key)
);
create table mocks (
  id integer primary key, name text not null, started_at integer not null, duration_min integer not null,
  finished_at integer, problems text not null
);
create table settings (key text primary key, value text not null);
create table secrets (key text primary key, value text not null);
create table sync_state (
  platform text primary key, last_ok integer, cursor integer, rating integer, max_rating integer,
  remote_total integer, error text, warning text
);
create table rating_history (platform text not null, t integer not null, rating integer not null, primary key (platform, t));
create table cache (key text primary key, value text not null, fetched_at integer not null);
`,
  `
create table skillrack_days (day text primary key, solved integer not null, at integer not null);
create table skillrack_totals (id integer primary key check (id = 1), totals text not null);
`
]

export const DEFAULT_SETTINGS: Settings = {
  onboarded: false,
  name: '',
  usernames: { leetcode: '', codeforces: '', atcoder: '', gfg: '' },
  track: 'B',
  focus: 'both',
  dailyGoal: 3,
  targetDate: null,
  targetCompanies: [],
  reminders: true,
  reminderTime: '20:00',
  contestReminders: true,
  contestLeadMin: 30,
  contestPlatforms: ['leetcode', 'codeforces', 'atcoder', 'gfg'],
  launchAtStartup: false,
  theme: 'system',
  aiModel: 'gemini-3.6-flash'
}

export interface CardRow {
  key: string
  due: number
  card: string
}
export interface DailyRow {
  id: number
  date: string
  key: string
  kind: 'interview' | 'rated'
  reasons: string[]
  status: 'open' | 'swapped' | 'skipped'
}

const PROBLEM = 'p.key, p.platform, p.title, p.url, p.difficulty, p.rating, p.topic, p.guide_no guideNo'

export class Store {
  db: DatabaseSync

  constructor(readonly file: string) {
    this.db = this.open()
  }

  private open(): DatabaseSync {
    const db = new DatabaseSync(this.file)
    db.exec('pragma journal_mode = wal; pragma busy_timeout = 3000')
    const version = schemaVersion(db)
    if (version > MIGRATIONS.length) {
      db.close()
      throw new Error('This data was saved by a newer version of DSA Desk. Update the app to open it.')
    }
    for (let v = version; v < MIGRATIONS.length; v++) {
      db.exec(`begin; ${MIGRATIONS[v]}; pragma user_version = ${v + 1}; commit`)
    }
    return db
  }

  close(): void {
    this.db.close()
  }
  reopen(): void {
    this.db = this.open()
  }

  private all<T>(sql: string, ...args: any[]): T[] {
    return this.db.prepare(sql).all(...args) as T[]
  }
  private one<T>(sql: string, ...args: any[]): T | undefined {
    return this.db.prepare(sql).get(...args) as T | undefined
  }
  private run(sql: string, ...args: any[]): number {
    return Number(this.db.prepare(sql).run(...args).changes)
  }

  transaction<T>(fn: () => T): T {
    if (this.db.isTransaction) return fn()
    this.db.exec('begin immediate')
    try {
      const out = fn()
      this.db.exec('commit')
      return out
    } catch (e) {
      this.db.exec('rollback')
      throw e
    }
  }

  // Settings and secrets
  getSettings(): Settings {
    const rows = this.all<{ key: string; value: string }>('select key, value from settings')
    const stored = Object.fromEntries(rows.map((r) => [r.key, JSON.parse(r.value)])) as Partial<Settings>
    return { ...DEFAULT_SETTINGS, ...stored, usernames: { ...DEFAULT_SETTINGS.usernames, ...stored.usernames } }
  }
  setSettings(patch: Partial<Settings>): Settings {
    this.transaction(() => {
      for (const [k, v] of Object.entries(patch)) {
        if (k in DEFAULT_SETTINGS) this.run('insert or replace into settings (key, value) values (?, ?)', k, JSON.stringify(v))
      }
    })
    return this.getSettings()
  }
  getSecret(key: string): string | null {
    return this.one<{ value: string }>('select value from secrets where key = ?', key)?.value ?? null
  }
  setSecret(key: string, value: string | null): void {
    if (value === null) this.run('delete from secrets where key = ?', key)
    else this.run('insert or replace into secrets (key, value) values (?, ?)', key, value)
  }
  allSecrets(): [string, string][] {
    return this.all<{ key: string; value: string }>('select key, value from secrets').map((r) => [r.key, r.value])
  }

  // Problems
  upsertProblem(p: Problem): void {
    this.run(
      `insert into problems (key, platform, title, url, difficulty, rating, topic, guide_no) values (?, ?, ?, ?, ?, ?, ?, ?)
       on conflict (key) do update set title = excluded.title, url = excluded.url,
         difficulty = coalesce(excluded.difficulty, difficulty), rating = coalesce(excluded.rating, rating),
         topic = coalesce(excluded.topic, topic), guide_no = coalesce(excluded.guide_no, guide_no)`,
      p.key, p.platform, p.title, p.url, p.difficulty, p.rating, p.topic, p.guideNo
    )
  }
  getProblem(key: string): Problem | null {
    return this.one<Problem>(`select ${PROBLEM} from problems p where key = ?`, key) ?? null
  }

  // Activity
  /** Returns true if this exact event wasn't recorded yet. */
  addEvent(a: Activity): boolean {
    return (
      this.run(
        'insert or ignore into events (problem_key, at, kind, source, dated, grade, minutes) values (?, ?, ?, ?, ?, ?, ?)',
        a.key, a.at, a.kind, a.source, a.dated ? 1 : 0, a.grade, a.minutes
      ) > 0
    )
  }
  events(): Activity[] {
    return this.all<Omit<Activity, 'dated'> & { dated: number }>(
      'select problem_key key, at, kind, source, dated, grade, minutes from events order by at'
    ).map((e) => ({ ...e, dated: !!e.dated }))
  }
  /** Distinct problems per local day, from events whose day is known, plus SkillRack's solves. */
  activeDays(): { day: string; count: number }[] {
    return this.all(`select day, sum(n) count from (
      select date(at / 1000, 'unixepoch', 'localtime') day, count(distinct problem_key) n from events where dated = 1 group by 1
      union all select day, solved from skillrack_days) group by day`)
  }
  /** What was solved and revised on each local day, newest first. A solve both marked by hand and synced that day is one entry. */
  log(): (Problem & { day: string; at: number; kind: EventKind; source: EventSource; minutes: number | null })[] {
    return this.all(`select ${PROBLEM}, date(e.at / 1000, 'unixepoch', 'localtime') day, min(e.at) at, e.kind, e.source, sum(e.minutes) minutes
      from events e join problems p on p.key = e.problem_key where e.dated = 1 group by day, p.key, e.kind order by min(e.at) desc`)
  }
  activeKeysSince(t: number): Set<string> {
    return new Set(this.all<{ key: string }>('select distinct problem_key key from events where dated = 1 and at >= ?', t).map((r) => r.key))
  }
  solvedKeys(): Set<string> {
    return new Set(this.all<{ key: string }>("select distinct problem_key key from events where kind = 'solve'").map((r) => r.key))
  }
  solvedProblems(): (Problem & { lastAt: number | null; times: number })[] {
    return this.all(`select ${PROBLEM}, max(case when e.dated = 1 then e.at end) lastAt, count(*) times
      from events e join problems p on p.key = e.problem_key where e.kind = 'solve' group by p.key order by lastAt desc nulls last`)
  }
  /** Undo: forget everything recorded about solving this problem. Notes and mistakes stay. */
  removeSolves(key: string): void {
    this.transaction(() => {
      this.run('delete from events where problem_key = ?', key)
      this.run('delete from cards where problem_key = ?', key)
    })
  }

  // Revision cards
  getCard(key: string): CardRow | null {
    return this.one<CardRow>('select problem_key key, due, card from cards where problem_key = ?', key) ?? null
  }
  setCard(c: CardRow): void {
    this.run('insert or replace into cards (problem_key, due, card) values (?, ?, ?)', c.key, c.due, c.card)
  }
  removeCard(key: string): void {
    this.run('delete from cards where problem_key = ?', key)
  }
  cards(): (Problem & { due: number; card: string })[] {
    return this.all(`select ${PROBLEM}, c.due, c.card from cards c join problems p on p.key = c.problem_key order by c.due`)
  }

  // Mistakes, notes, chats
  listMistakes(): Mistake[] {
    return this.all(`select id, problem_key problemKey, title, mistake, why, insight, pattern, avoid, created_at createdAt
      from mistakes order by created_at desc`)
  }
  saveMistake(id: number | null, m: MistakeInput, createdAt = Date.now()): void {
    const v = [m.problemKey, m.title, m.mistake, m.why, m.insight, m.pattern, m.avoid]
    if (id == null) {
      this.run('insert into mistakes (problem_key, title, mistake, why, insight, pattern, avoid, created_at) values (?, ?, ?, ?, ?, ?, ?, ?)', ...v, createdAt)
    } else {
      this.run('update mistakes set problem_key = ?, title = ?, mistake = ?, why = ?, insight = ?, pattern = ?, avoid = ? where id = ?', ...v, id)
    }
  }
  deleteMistake(id: number): void {
    this.run('delete from mistakes where id = ?', id)
  }
  getNote(key: string): Note {
    return this.one<Note>('select note, solution, language from notes where problem_key = ?', key) ?? { note: '', solution: '', language: '' }
  }
  setNote(key: string, n: Note): void {
    this.run('insert or replace into notes (problem_key, note, solution, language) values (?, ?, ?, ?)', key, n.note, n.solution, n.language)
  }
  getChat<T>(key: string): T[] {
    const r = this.one<{ messages: string }>('select messages from chats where problem_key = ?', key)
    return r ? JSON.parse(r.messages) : []
  }
  setChat(key: string, messages: unknown[]): void {
    if (messages.length) this.run('insert or replace into chats (problem_key, messages) values (?, ?)', key, JSON.stringify(messages))
    else this.run('delete from chats where problem_key = ?', key)
  }

  // Daily picks
  dailyRows(from: string, to: string): DailyRow[] {
    return this.all<Omit<DailyRow, 'reasons'> & { reasons: string }>(
      'select id, date, problem_key key, kind, reasons, status from daily where date between ? and ? order by id', from, to
    ).map((r) => ({ ...r, reasons: JSON.parse(r.reasons) }))
  }
  addDaily(date: string, key: string, kind: string, reasons: string[]): void {
    this.run("insert or ignore into daily (date, problem_key, kind, reasons, status) values (?, ?, ?, ?, 'open')", date, key, kind, JSON.stringify(reasons))
  }
  setDailyStatus(id: number, status: DailyRow['status']): void {
    this.run('update daily set status = ? where id = ?', status, id)
  }

  /** Drops a day's unsolved picks, so they can be chosen again with new settings. */
  clearOpenDaily(date: string): void {
    this.run("delete from daily where date = ? and status = 'open' and problem_key not in (select problem_key from events where kind = 'solve')", date)
  }

  // Mock interviews
  mocks(): (Omit<Mock, 'problems'> & { keys: string[] })[] {
    return this.all<any>('select id, name, started_at startedAt, duration_min durationMin, finished_at finishedAt, problems from mocks order by id desc')
      .map(({ problems, ...m }) => ({ ...m, keys: JSON.parse(problems) }))
  }
  startMock(name: string, durationMin: number, keys: string[]): void {
    this.run('insert into mocks (name, started_at, duration_min, problems) values (?, ?, ?, ?)', name, Date.now(), durationMin, JSON.stringify(keys))
  }
  finishMock(id: number, at: number): void {
    this.run('update mocks set finished_at = ? where id = ? and finished_at is null', at, id)
  }

  // Sync
  getSyncState(platform: SyncState['platform']): SyncState {
    return (
      this.one<SyncState>(
        `select platform, last_ok lastOk, cursor, rating, max_rating maxRating, remote_total remoteTotal, error, warning
         from sync_state where platform = ?`, platform
      ) ?? { platform, lastOk: null, cursor: null, rating: null, maxRating: null, remoteTotal: null, error: null, warning: null }
    )
  }
  setSyncState(platform: SyncState['platform'], patch: Partial<SyncState>): void {
    const s = { ...this.getSyncState(platform), ...patch }
    this.run(
      'insert or replace into sync_state (platform, last_ok, cursor, rating, max_rating, remote_total, error, warning) values (?, ?, ?, ?, ?, ?, ?, ?)',
      platform, s.lastOk, s.cursor, s.rating, s.maxRating, s.remoteTotal, s.error, s.warning
    )
  }
  /** Forget what was synced for a platform (after a username change). Problems the user marked by hand keep their manual events. */
  resetPlatform(platform: Platform): void {
    const like = `${PREFIX[platform]}%`
    this.transaction(() => {
      this.run("delete from events where problem_key like ? and source != 'manual' and kind = 'solve'", like)
      this.run(
        `delete from events where problem_key like ?1 and kind = 'review'
           and problem_key not in (select problem_key from events where kind = 'solve')`, like
      )
      this.run('delete from cards where problem_key like ? and problem_key not in (select problem_key from events)', like)
      this.run('delete from sync_state where platform = ?', platform)
      this.run('delete from rating_history where platform = ?', platform)
      for (const k of ['upsolve', 'failed', 'contests']) this.run('delete from cache where key = ?', `${k}:${platform}`)
    })
  }

  // SkillRack
  skillrackTotals(): SkillrackTotals | null {
    const r = this.one<{ totals: string }>('select totals from skillrack_totals')
    return r ? JSON.parse(r.totals) : null
  }
  skillrackDays(): { day: string; solved: number; at: number }[] {
    return this.all('select day, solved, at from skillrack_days')
  }
  /** Counts what was solved since the last sync towards `day`. The first sync only sets the starting point. */
  saveSkillrack(totals: SkillrackTotals, day: string, at: number): number {
    return this.transaction(() => {
      const before = this.getSyncState('skillrack').remoteTotal
      const added = before == null ? 0 : Math.max(0, totals.solved - before)
      if (added) {
        this.run('insert into skillrack_days (day, solved, at) values (?, ?, ?) on conflict (day) do update set solved = solved + excluded.solved, at = excluded.at', day, added, at)
      }
      this.run('insert or replace into skillrack_totals (id, totals) values (1, ?)', JSON.stringify(totals))
      // Keeps the highest total, so a page that briefly shows too few doesn't count old solves again.
      this.setSyncState('skillrack', { lastOk: at, error: null, remoteTotal: Math.max(before ?? 0, totals.solved) })
      return added
    })
  }
  resetSkillrack(): void {
    this.transaction(() => {
      this.run('delete from skillrack_days')
      this.run('delete from skillrack_totals')
      this.run("delete from sync_state where platform = 'skillrack'")
    })
  }
  setRatingHistory(platform: Platform, points: { t: number; rating: number }[]): void {
    this.transaction(() => {
      for (const p of points) this.run('insert or replace into rating_history (platform, t, rating) values (?, ?, ?)', platform, p.t, p.rating)
    })
  }
  ratingHistory(platform: Platform): { t: number; rating: number }[] {
    return this.all('select t, rating from rating_history where platform = ? order by t', platform)
  }

  // Cache
  cacheGet<T>(key: string, maxAgeMs = Infinity): T | null {
    const r = this.one<{ value: string; at: number }>('select value, fetched_at at from cache where key = ?', key)
    return r && Date.now() - r.at <= maxAgeMs ? JSON.parse(r.value) : null
  }
  cacheSet(key: string, value: unknown): void {
    this.run('insert or replace into cache (key, value, fetched_at) values (?, ?, ?)', key, JSON.stringify(value), Date.now())
  }
  cacheDelete(key: string): void {
    this.run('delete from cache where key = ?', key)
  }
  pruneCache(): void {
    this.run("delete from cache where fetched_at < ? and key != 'timer'", Date.now() - 30 * DAY_MS)
  }
}

export function schemaVersion(db: DatabaseSync): number {
  return (db.prepare('pragma user_version').get() as { user_version: number }).user_version
}
