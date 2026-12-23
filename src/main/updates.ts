import { app } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { AppUpdater } from 'electron-updater'

export type UpdateStatus = 'unavailable' | 'current' | 'ready'
let status: UpdateStatus = 'unavailable'
let updater: AppUpdater | null = null

export const updateStatus = () => status

/** Checks GitHub Releases daily. Does nothing until the installer is built with a release repository. */
export async function startUpdates(onReady: () => void): Promise<void> {
  if (!app.isPackaged || !existsSync(join(process.resourcesPath, 'app-update.yml'))) return
  updater = (await import('electron-updater')).default.autoUpdater
  status = 'current'
  updater.on('update-downloaded', () => {
    status = 'ready'
    onReady()
  })
  updater.on('error', (e) => console.error('Update check failed:', e.message))
  const check = () => void updater!.checkForUpdates().catch(() => {})
  check()
  setInterval(check, 86_400_000)
}

export function installUpdate(): void {
  if (status === 'ready') updater?.quitAndInstall(true, true) // silent, then reopen
}
