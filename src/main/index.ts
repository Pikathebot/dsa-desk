import { BrowserWindow, Menu, Notification, Tray, app, dialog, nativeImage, nativeTheme, safeStorage, shell } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import icon from '../../resources/icon.png?asset'
import trayIcon from '../../resources/tray.png?asset'
import { dateKey } from '../shared/dates'
import { PLATFORM_LABEL, type Guide, type Settings } from '../shared/types'
import { autoBackup } from './backup'
import guide from './data/guide.json'
import { Store } from './db'
import { backupDir, broadcast, registerIpc, syncAll } from './ipc'
import { Service, type Crypt } from './service'
import { startUpdates } from './updates'

const SYNC_EVERY_MS = 3 * 3_600_000
const SYNC_ON_OPEN_MS = 10 * 60_000

let win: BrowserWindow | null = null
let tray: Tray | null = null
let service: Service
let lastSync = 0

const crypt: Crypt = {
  encrypt(text) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows can’t encrypt this right now, so it wasn’t saved.')
    return safeStorage.encryptString(text).toString('base64')
  },
  decrypt: (stored) => safeStorage.decryptString(Buffer.from(stored, 'base64'))
}

function sync(): void {
  lastSync = Date.now()
  void syncAll(service)
  service.contests().then(() => broadcast('data-changed'), () => {})
}

/** The window is destroyed when closed, so only the small background process stays in the tray. */
function showWindow(page?: string): void {
  if (win) {
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    if (page) win.webContents.send('navigate', page)
  } else {
    win = new BrowserWindow({
      width: 1240,
      height: 820,
      minWidth: 880,
      minHeight: 600,
      show: false,
      title: 'DSA Desk',
      icon,
      autoHideMenuBar: true,
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1c19' : '#f7f3ea',
      webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), sandbox: true }
    })
    win.once('ready-to-show', () => win?.show())
    win.on('closed', () => (win = null))
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('https://')) void shell.openExternal(url)
      return { action: 'deny' }
    })
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    const hash = page ?? 'dashboard'
    if (process.env.ELECTRON_RENDERER_URL && !app.isPackaged) void win.loadURL(`${process.env.ELECTRON_RENDERER_URL}#${hash}`)
    else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'), { hash })
  }
  if (Date.now() - lastSync > SYNC_ON_OPEN_MS) sync()
}

function createTray(): void {
  tray = new Tray(nativeImage.createFromPath(trayIcon))
  tray.setToolTip('DSA Desk')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Dashboard', click: () => showWindow('dashboard') },
      { label: 'Today', click: () => showWindow('today') },
      { label: 'Contests', click: () => showWindow('contests') },
      { label: 'Sync now', click: sync },
      { type: 'separator' },
      { label: 'Quit DSA Desk', click: () => app.quit() }
    ])
  )
  tray.on('click', () => showWindow())
}

/** Runs once a minute. What was already shown is stored, so a restart doesn't repeat it. */
function remind(): void {
  const { store } = service
  const s = store.getSettings()
  const notify = (id: string, title: string, body: string, page: string) => {
    const key = `fired:${dateKey()}:${id}`
    if (store.cacheGet(key) || !Notification.isSupported()) return
    store.cacheSet(key, true)
    const n = new Notification({ title, body, icon })
    n.on('click', () => showWindow(page))
    n.show()
  }
  if (s.contestReminders) {
    for (const c of service.cachedContests()) {
      const mins = Math.round((c.start - Date.now()) / 60_000)
      if (mins >= 0 && mins <= s.contestLeadMin) {
        notify(`contest:${c.id}`, c.name, `Starts ${mins <= 1 ? 'now' : `in ${mins} minutes`} on ${PLATFORM_LABEL[c.platform]}.`, 'contests')
      }
    }
  }
  if (!s.reminders) return
  const now = new Date()
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  const p = service.progress()
  if (time >= s.reminderTime && p.doneToday < p.goal) {
    const left = p.goal - p.doneToday
    notify('goal', 'Time to practise', `${left} problem${left > 1 ? 's' : ''} left to reach today’s goal.`, 'today')
  }
  if (time >= '22:00' && p.streak > 0 && p.doneToday === 0) notify('streak', `Keep your ${p.streak}-day streak`, 'One problem or revision before midnight keeps it going.', 'today')
}

function applySettings(s: Settings): void {
  nativeTheme.themeSource = s.theme
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: s.launchAtStartup, args: ['--hidden'] })
}

function daily(): void {
  try {
    service.store.pruneCache()
    autoBackup(service.store, backupDir())
  } catch (e) {
    console.error('Automatic backup failed:', e)
  }
}

// These screens are mostly text; drawing them without the GPU saves about 80 MB and still scrolls smoothly.
app.disableHardwareAcceleration()

// Its own data folder, so it never touches the first version's data.
app.setPath('userData', (!app.isPackaged && process.env.DSA_DESK_DATA) || join(app.getPath('appData'), 'dsa-desk-next'))
mkdirSync(app.getPath('userData'), { recursive: true })

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => showWindow())
  // Closing the window keeps reminders and sync running in the tray.
  app.on('window-all-closed', () => {})
  app.whenReady().then(() => {
    app.setAppUserModelId('com.dsadesk.next')
    let store: Store
    try {
      store = new Store(join(app.getPath('userData'), 'dsa-desk.db'))
    } catch (e) {
      dialog.showErrorBox('DSA Desk can’t open your data', (e as Error).message)
      app.exit(1)
      return
    }
    app.on('will-quit', () => store.close())
    service = new Service(store, guide as unknown as Guide, crypt, () => broadcast('data-changed'))
    registerIpc(service, applySettings)
    applySettings(store.getSettings())
    createTray()
    if (process.argv.includes('--hidden')) sync()
    else showWindow()
    daily()
    setInterval(sync, SYNC_EVERY_MS)
    setInterval(daily, 3_600_000)
    setInterval(remind, 60_000)
    void startUpdates(() => broadcast('update'))
  })
}
