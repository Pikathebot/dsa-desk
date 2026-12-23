import { useEffect, useState, type ReactNode } from 'react'
import { BookOpenText, Building2, CalendarCheck, ChartColumn, CloudRain, Coffee, Flag, LayoutDashboard, Moon, NotebookPen, PanelLeftClose, PanelLeftOpen, RefreshCw, Repeat, Settings, Sun, Swords, Volume2 } from 'lucide-react'
import { playAmbient, type Sound } from './ambient'
import { api } from './api'
import { plural, useShell } from './ui'

const ICONS: Record<string, ReactNode> = {
  dashboard: <LayoutDashboard />, today: <Coffee />, problems: <BookOpenText />, revision: <Repeat />, practice: <Swords />,
  companies: <Building2 />, contests: <Flag />, mistakes: <NotebookPen />, stats: <ChartColumn />, settings: <Settings />,
  log: <CalendarCheck />
}

function useDark(): boolean {
  const [query] = useState(() => matchMedia('(prefers-color-scheme: dark)'))
  const [dark, setDark] = useState(query.matches)
  useEffect(() => {
    const on = () => setDark(query.matches)
    query.addEventListener('change', on)
    return () => query.removeEventListener('change', on)
  }, [query])
  return dark
}

export function Sidebar({ pages, page, children }: { pages: [string, string][]; page: string; children: ReactNode }) {
  const { go, act, toast } = useShell()
  const dark = useDark()
  const [small, setSmall] = useState(() => localStorage.getItem('sidebar') === 'small')
  const [sound, setSound] = useState<Sound | null>(null)
  const [syncing, setSyncing] = useState(false)
  useEffect(() => localStorage.setItem('sidebar', small ? 'small' : 'full'), [small])
  useEffect(() => {
    playAmbient(sound)
  }, [sound])

  const sync = async () => {
    setSyncing(true)
    await act(
      api.sync().then((results) => {
        const failed = results.filter((r) => !r.ok)
        const added = results.reduce((a, r) => a + r.added, 0)
        if (!results.length) toast('Add your usernames in Settings first')
        else if (failed.length) toast(failed.map((r) => r.message).join('. '), true)
        else toast(added ? `${plural(added, 'new solve')}` : 'Everything is up to date')
      })
    )
    setSyncing(false)
  }
  const button = (label: string, icon: ReactNode, onClick: () => void, extra: object = {}) => (
    <button title={small ? label : undefined} aria-label={label} onClick={onClick} {...extra}>
      {icon}
      <span>{label}</span>
    </button>
  )
  return (
    <aside className={small ? 'side small' : 'side'}>
      <div className="brand">
        <span className="logo"><Coffee /></span>
        <span>
          <strong>DSA Desk</strong>
          <small>study, steadily</small>
        </span>
      </div>
      <nav aria-label="Pages">
        {pages.map(([id, label], i) => (
          <button key={id} title={i < 10 ? `${label} (${(i + 1) % 10})` : label} aria-current={page === id ? 'page' : undefined} onClick={() => go(id)}>
            {ICONS[id]}
            <span>{label}</span>
          </button>
        ))}
      </nav>
      <div className="side-foot">
        {!small && children}
        <p className="eyebrow">Ambience</p>
        {button('Soft rain', <CloudRain />, () => setSound(sound === 'rain' ? null : 'rain'), { 'aria-pressed': sound === 'rain' })}
        {button('Brown noise', <Volume2 />, () => setSound(sound === 'brown' ? null : 'brown'), { 'aria-pressed': sound === 'brown' })}
        <hr />
        {button(dark ? 'Paper mode' : 'Night desk', dark ? <Sun /> : <Moon />, () => void act(api.setSettings({ theme: dark ? 'light' : 'dark' })))}
        {button(syncing ? 'Syncing…' : 'Sync platforms', <RefreshCw />, () => void sync(), { disabled: syncing })}
        {button(small ? 'Expand' : 'Collapse', small ? <PanelLeftOpen /> : <PanelLeftClose />, () => setSmall(!small))}
      </div>
    </aside>
  )
}
