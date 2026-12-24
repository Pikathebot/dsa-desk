import { BrowserWindow, app, dialog, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import { dateKey } from '../shared/dates'
import { PLATFORMS, type Grade, type MistakeInput, type Note, type Platform, type Settings } from '../shared/types'
import type { Preset } from './ai'
import { exportBackup, restoreBackup } from './backup'
import { importLegacy } from './legacy'
import type { SecretName, Service } from './service'
import { syncPlatform, type SyncResult } from './sync'
import { syncSkillrack } from './sync/skillrack'
import { installUpdate, updateStatus } from './updates'

export const backupDir = () => join(app.getPath('userData'), 'backups')
const legacyFile = () => join(app.getPath('appData'), 'DSA Desk', 'dsa-desk.db')

export function broadcast(channel: 'data-changed' | 'navigate' | 'update' | 'ai-text', ...args: unknown[]): void {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(channel, ...args)
}
const changed = () => broadcast('data-changed')

export async function syncAll(service: Service, only?: Platform | 'skillrack'): Promise<SyncResult[]> {
  service.retryRated()
  const names = service.store.getSettings().usernames
  const targets = only ? [only] : [...PLATFORMS.filter((p) => names[p].trim()), ...(service.secret('skillrack') ? (['skillrack'] as const) : [])]
  // Show each platform's result as it arrives instead of waiting for the slowest.
  return Promise.all(
    targets.map(async (p) => {
      const r = await (p === 'skillrack' ? syncSkillrack(service.syncContext) : syncPlatform(service.syncContext, p))
      changed()
      return r
    })
  )
}

/** Runs a change, then tells every screen to refresh. */
const then =
  <A extends unknown[], R>(fn: (...args: A) => R) =>
  (...args: A): R => {
    const out = fn(...args)
    changed()
    return out
  }

function createHandlers(service: Service, onSettings: (s: Settings) => void) {
  const { store } = service
  return {
    info: () => ({ version: app.getVersion(), update: updateStatus(), guideTopics: service.guide.topics, companies: service.companies() }),
    getSettings: () => ({ ...store.getSettings(), hasGeminiKey: !!service.secret('gemini'), hasLeetcodeCookie: !!service.secret('leetcode') }),
    setSettings: (patch: Partial<Settings>) => {
      const { settings, renamed } = service.setSettings(patch)
      onSettings(settings)
      // The theme is pure CSS, so nothing needs to reload for it.
      if (Object.keys(patch).some((k) => k !== 'theme')) changed()
      for (const p of renamed) if (settings.usernames[p].trim()) void syncAll(service, p)
    },
    setSecret: (name: SecretName, value: string) => {
      service.setSecret(name, value)
      changed()
      if (name === 'leetcode' && value.trim() && store.getSettings().usernames.leetcode.trim()) void syncAll(service, 'leetcode')
      if (name === 'skillrack' && value.trim()) void syncAll(service, 'skillrack')
    },

    progress: () => service.progress(),
    today: () => service.today(),
    platformDailies: () => service.platformDailies(),
    replacePick: then((id: number, skip: boolean) => store.setDailyStatus(id, skip ? 'skipped' : 'swapped')),
    bonusPick: then(() => service.bonusPick()),

    log: () => ({ entries: store.log(), skillrack: store.skillrackDays() }),
    problems: () => service.problems(),
    problem: (key: string) => service.problem(key),
    record: then((key: string, kind: 'solve' | 'review', grade: Grade, minutes: number | null) => service.record(key, kind, grade, minutes)),
    unmark: then((key: string) => store.removeSolves(key)),
    stopRevising: then((key: string) => store.removeCard(key)),
    saveNote: (key: string, note: Note) => store.setNote(key, note),
    revisions: () => service.revisions(),

    timer: () => service.timer(),
    startTimer: then((key: string) => service.startTimer(key)),
    pauseTimer: then(() => service.pauseTimer()),
    clearTimer: then(() => service.clearTimer()),

    mistakes: () => store.listMistakes(),
    saveMistake: then((id: number | null, m: MistakeInput) => store.saveMistake(id, m)),
    deleteMistake: then((id: number) => store.deleteMistake(id)),

    mocks: () => service.mocks(),
    startMock: then((from: { set: number } | { company: string }, durationMin: number) => service.startMock(from, durationMin)),
    finishMock: then((id: number) => store.finishMock(id, Date.now())),
    upsolve: () => service.upsolve(),

    companyPrep: () => service.companyPrep(),
    contests: (force?: boolean) => service.contests(force),
    stats: () => service.stats(),
    platforms: () => service.platforms(),
    skillrack: () => service.skillrack(),
    sync: (platform?: Platform) => syncAll(service, platform),

    chat: (key: string) => service.chat(key),
    ask: (key: string, preset: Preset | null, text: string) => service.ask(key, preset, text, (answer) => broadcast('ai-text', key, answer)),
    clearChat: (key: string) => service.clearChat(key),

    importOld: () => {
      const summary = importLegacy(store, legacyFile())
      onSettings(store.getSettings())
      changed()
      void syncAll(service)
      return summary
    },
    exportBackup: async (): Promise<string | null> => {
      const r = await dialog.showSaveDialog({ defaultPath: join(app.getPath('documents'), `dsa-desk-${dateKey()}.db`), filters: [{ name: 'DSA Desk backup', extensions: ['db'] }] })
      if (r.canceled) return null
      exportBackup(store, r.filePath)
      return r.filePath
    },
    /** Returns where the replaced data was saved, or null if the user cancelled. */
    restoreBackup: async (): Promise<string | null> => {
      const r = await dialog.showOpenDialog({ defaultPath: backupDir(), properties: ['openFile'], filters: [{ name: 'DSA Desk backup', extensions: ['db'] }] })
      if (r.canceled) return null
      const safety = restoreBackup(store, r.filePaths[0], backupDir())
      service.seedSheet()
      onSettings(store.getSettings())
      changed()
      return safety
    },
    openBackups: () => shell.openPath(backupDir()),
    installUpdate: () => installUpdate(),
    openExternal: async (url: string) => {
      if (/^https:\/\//.test(url)) await shell.openExternal(url)
    }
  }
}

type Handlers = ReturnType<typeof createHandlers>
/** What the interface can call: every handler, as a promise. */
export type Api = { [K in keyof Handlers]: (...args: Parameters<Handlers[K]>) => Promise<Awaited<ReturnType<Handlers[K]>>> }

export function registerIpc(service: Service, onSettings: (s: Settings) => void): void {
  const handlers = createHandlers(service, onSettings) as Record<string, (...args: any[]) => unknown>
  ipcMain.handle('api', (_e, name: string, args: unknown[]) => {
    if (!Object.hasOwn(handlers, name)) throw new Error(`Unknown call: ${name}`)
    return handlers[name](...args)
  })
}
