import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { dateKey } from '../shared/dates'
import { MIGRATIONS, schemaVersion, type Store } from './db'

const KEEP = 10

/** Writes a complete copy of the data. API keys and cookies are left out. */
export function exportBackup(store: Store, target: string): void {
  const tmp = `${target}.tmp`
  rmSync(tmp, { force: true })
  store.db.prepare('vacuum into ?').run(tmp)
  const db = new DatabaseSync(tmp)
  try {
    // Vacuum again, so deleted secrets don't linger in free pages.
    db.exec('delete from secrets; vacuum')
  } finally {
    db.close()
  }
  renameSync(tmp, target)
}

/** One backup a day, keeping the last ten. */
export function autoBackup(store: Store, dir: string, label = dateKey()): void {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `dsa-desk-${label}.db`)
  if (!existsSync(file)) exportBackup(store, file)
  const daily = readdirSync(dir).filter((f) => /^dsa-desk-\d{4}-\d\d-\d\d\.db$/.test(f)).sort()
  for (const f of daily.slice(0, -KEEP)) rmSync(join(dir, f))
}

/** Replaces all data with a backup. The current data is saved first, and your keys are kept. Returns that safety copy's path. */
export function restoreBackup(store: Store, source: string, dir: string): string {
  let version = 0
  let ok = false
  try {
    const db = new DatabaseSync(source, { readOnly: true })
    try {
      ok = (db.prepare('pragma integrity_check').get() as { integrity_check: string }).integrity_check === 'ok'
      version = schemaVersion(db)
      db.prepare('select count(*) from events').get()
      db.prepare('select count(*) from secrets').get()
    } finally {
      db.close()
    }
  } catch {
    ok = false
  }
  if (!ok || version < 1) throw new Error('That file isn’t a DSA Desk backup, or it is damaged.')
  if (version > MIGRATIONS.length) throw new Error('That backup is from a newer version of DSA Desk. Update the app first.')

  mkdirSync(dir, { recursive: true })
  const safety = join(dir, `before-restore-${Date.now()}.db`)
  exportBackup(store, safety)
  const secrets = store.allSecrets()
  store.close()
  try {
    for (const s of ['-wal', '-shm']) rmSync(store.file + s, { force: true })
    copyFileSync(source, store.file)
  } catch (e) {
    copyFileSync(safety, store.file)
    throw e
  } finally {
    store.reopen()
    for (const [k, v] of secrets) store.setSecret(k, v)
  }
  return safety
}
