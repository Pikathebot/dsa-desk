import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { PLATFORMS, type Grade, type Platform, type Settings } from '../shared/types'
import type { Store } from './db'
import { cardFromLadder } from './engine/revision'

export interface ImportSummary {
  solves: number
  revisions: number
  mistakes: number
}

/** Settings that mean the same thing in both versions. Secrets are left out on purpose. */
const SETTINGS = ['name', 'usernames', 'track', 'dailyGoal', 'targetCompanies', 'reminders', 'reminderTime', 'contestReminders', 'contestLeadMin', 'contestPlatforms', 'theme', 'aiModel']

/** Copies data from the first version of DSA Desk. Works on a temporary copy; the original is only read. */
export function importLegacy(store: Store, file: string): ImportSummary {
  if (!existsSync(file)) throw new Error('No data from the first version of DSA Desk was found on this computer.')
  const dir = mkdtempSync(join(tmpdir(), 'dsa-desk-import-'))
  try {
    const copy = join(dir, 'old.db')
    // The -wal file holds the newest changes when the old app is still running.
    for (const suffix of ['', '-wal']) if (existsSync(file + suffix)) copyFileSync(file + suffix, copy + suffix)
    const old = new DatabaseSync(copy)
    try {
      const check = old.prepare('pragma integrity_check').get() as { integrity_check: string }
      if (check.integrity_check !== 'ok') throw new Error('The old data was changing while it was copied. Close the old DSA Desk and try again.')
      return copyInto(store, old)
    } finally {
      old.close()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * Adding a LeetCode cookie made the first version stamp every old solve with the time of the sync.
 * LeetCode's own times are whole seconds, so a "synced" time with milliseconds is one of those.
 */
const falselyDated = (s: { problem_key: string; source: string; solved_at: number }) =>
  s.source === 'sync' && s.problem_key.startsWith('lc:') && s.solved_at % 1000 !== 0

function copyInto(store: Store, old: DatabaseSync): ImportSummary {
  const rows = (sql: string) => old.prepare(sql).all() as any[]
  return store.transaction(() => {
    const settings: Record<string, unknown> = {}
    for (const r of rows('select key, value from settings')) if (SETTINGS.includes(r.key)) settings[r.key] = JSON.parse(r.value)
    // Clear synced data for any account that differs, exactly as changing a username in Settings does.
    const now = store.getSettings().usernames
    const next = { ...now, ...(settings.usernames as Partial<Record<Platform, string>>) }
    for (const p of PLATFORMS) if (now[p].trim() !== next[p].trim()) store.resetPlatform(p)
    store.setSettings(settings as Partial<Settings>)

    for (const p of rows('select * from problems')) {
      store.upsertProblem({ key: p.key, platform: p.platform, title: p.title, url: p.url, difficulty: p.difficulty, rating: p.rating, topic: p.topic, guideNo: p.guide_no })
    }
    const solves = rows('select * from solves')
    const solved = store.solvedKeys()
    for (const s of solves) {
      const dated = s.source !== 'import' && !falselyDated(s)
      if (!dated && solved.has(s.problem_key)) continue
      store.addEvent({ key: s.problem_key, at: s.solved_at, kind: 'solve', source: dated ? s.source : 'import', dated, grade: s.confidence as Grade | null, minutes: s.time_taken_min })
    }
    const revisions = rows('select * from revisions')
    // The old app could leave revisions behind after a username change; those have no solve.
    // It also queued the falsely dated ones all at once. Those that were never revised are left out.
    const kept = store.solvedKeys()
    const flooded = new Set(solves.filter((s) => falselyDated(s) && s.confidence == null).map((s) => s.problem_key))
    for (const r of revisions) if (kept.has(r.problem_key) && !(flooded.has(r.problem_key) && r.reps === 0) && !store.getCard(r.problem_key)) store.setCard(cardFromLadder(r.problem_key, r.due_at, r.interval_days, r.reps))

    const have = new Set(store.listMistakes().map((m) => `${m.createdAt}:${m.title}`))
    const mistakes = rows('select * from mistakes')
    for (const m of mistakes) {
      if (have.has(`${m.created_at}:${m.title}`)) continue
      store.saveMistake(null, { problemKey: m.problem_key, title: m.title, mistake: m.mistake, why: m.why, insight: m.insight, pattern: m.pattern, avoid: m.avoid }, m.created_at)
    }
    return { solves: solves.length, revisions: store.cards().length, mistakes: mistakes.length }
  })
}
