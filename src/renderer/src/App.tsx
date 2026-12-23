import { useCallback, useEffect, useMemo, useState } from 'react'
import { Celebrate } from './Celebrate'
import { Focus } from './Focus'
import { ProblemPanel } from './Panel'
import { Sidebar } from './Sidebar'
import { Welcome } from './Welcome'
import { api, useData } from './api'
import { Companies } from './pages/Companies'
import { Contests } from './pages/Contests'
import { Dashboard } from './pages/Dashboard'
import { Log } from './pages/Log'
import { Mistakes } from './pages/Mistakes'
import { Practice } from './pages/Practice'
import { Problems } from './pages/Problems'
import { Revision } from './pages/Revision'
import { SettingsPage } from './pages/Settings'
import { Stats } from './pages/Stats'
import { Today } from './pages/Today'
import { ShellContext, clock, elapsed, useShell, useTick, type Shell } from './ui'

/** Name, component and the line under the title. The dashboard greets the user instead. */
const PAGES = {
  dashboard: ['Dashboard', Dashboard, null],
  today: ['Today', Today, ''],
  problems: ['Problem Sheet', Problems, 'Your sheet, plus everything you’ve solved elsewhere.'],
  revision: ['Revision', Revision, 'Old friends, back just before you’d forget them.'],
  practice: ['Practice', Practice, 'Mock interviews and unfinished contests.'],
  companies: ['Company Prep', Companies, 'How ready you are, and what to solve next.'],
  contests: ['Contests', Contests, 'The next three weeks.'],
  mistakes: ['Mistake Log', Mistakes, 'Every mistake, only once.'],
  stats: ['Stats', Stats, 'Slow and steady adds up.'],
  settings: ['Settings', SettingsPage, 'Make it yours.'],
  // Last, so the number keys of the pages above stay the same.
  log: ['Daily Log', Log, 'What you solved and revised, day by day.']
} as const
type Page = keyof typeof PAGES
const IDS = Object.keys(PAGES) as Page[]
const NAV = IDS.map((id): [string, string] => [id, PAGES[id][0]])
const today = () => new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })

function TimerCard() {
  const { open, focus, act } = useShell()
  const { data: t } = useData(() => api.timer())
  useTick(t?.startedAt != null)
  if (!t) return null
  return (
    <div className="timer" role="group" aria-label="Solve timer">
      <button className="link" onClick={() => open(t.key)}>{t.title}</button>
      <strong>{clock(elapsed(t))}</strong>
      <span className="buttons">
        <button onClick={() => void act(t.startedAt == null ? api.startTimer(t.key) : api.pauseTimer())}>{t.startedAt == null ? 'Resume' : 'Pause'}</button>
        <button className="quiet" onClick={() => focus(t.key)}>Focus</button>
        <button className="quiet" onClick={() => void act(api.clearTimer())}>Discard</button>
      </span>
    </div>
  )
}

export function App() {
  const [page, setPage] = useState<Page>(() => (IDS.includes(location.hash.slice(1) as Page) ? (location.hash.slice(1) as Page) : 'dashboard'))
  const [logDay, setLogDay] = useState<string | null>(null)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null)
  const { data: info, reload } = useData(() => api.info())

  const go = useCallback((p: string, day?: string) => {
    if (!IDS.includes(p as Page)) return
    setPage(p as Page)
    setLogDay(day ?? null)
    setOpenKey(null)
    setFocusKey(null)
  }, [])
  const shell = useMemo<Shell>(() => {
    const toast = (text: string, bad = false) => setMessage({ text, bad })
    const act: Shell['act'] = (p, done) =>
      p.then(
        () => {
          if (done) toast(done)
          return true
        },
        (e: Error) => {
          toast(e.message, true)
          return false
        }
      )
    return {
      open: setOpenKey,
      focus: (key) => {
        setOpenKey(null)
        setFocusKey(key)
        void act(api.startTimer(key))
      },
      go,
      logDay,
      toast,
      act
    }
  }, [go, logDay])

  useEffect(() => window.desk.on('navigate', go), [go])
  useEffect(() => window.desk.on('update', () => void reload()), [reload])
  useEffect(() => {
    if (!message) return
    const id = setTimeout(() => setMessage(null), message.bad ? 9000 : 3500)
    return () => clearTimeout(id)
  }, [message])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof Element && e.target.closest('input, textarea, select')
      const target = /^\d$/.test(e.key) ? IDS[(Number(e.key) + 9) % 10] : undefined
      if (e.key === 'Escape') {
        setOpenKey(null)
        setFocusKey(null)
      } else if ((e.ctrlKey && e.key === 'k') || (e.key === '/' && !typing)) {
        e.preventDefault()
        go('problems')
        // The page may only just be mounting.
        requestAnimationFrame(() => document.getElementById('search')?.focus())
      } else if (target && !typing && !e.ctrlKey && !e.altKey && !e.metaKey) go(target)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go])

  const [title, View, subtitle] = PAGES[page]
  return (
    <ShellContext.Provider value={shell}>
      <Sidebar pages={NAV} page={page}>
        {info?.update === 'ready' && <button className="primary" onClick={() => void shell.act(api.installUpdate())}>Restart to update</button>}
        <TimerCard />
      </Sidebar>
      <main key={page}>
        <Welcome />
        {subtitle != null && (
          <header className="page-head">
            <div>
              <h1>{title}</h1>
              <p>{subtitle || today()}</p>
            </div>
          </header>
        )}
        <View />
      </main>
      {openKey && <ProblemPanel key={openKey} id={openKey} close={() => setOpenKey(null)} />}
      {focusKey && <Focus key={focusKey} id={focusKey} close={() => setFocusKey(null)} />}
      <Celebrate />
      <div className="toasts" role="status">
        {message && <button className={message.bad ? 'toast bad' : 'toast'} onClick={() => setMessage(null)} title="Dismiss">{message.text}</button>}
      </div>
    </ShellContext.Provider>
  )
}
