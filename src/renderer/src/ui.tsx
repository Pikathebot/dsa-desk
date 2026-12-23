import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { PLATFORM_LABEL, type Grade, type Problem, type Timer } from '../../shared/types'
import { api } from './api'

export interface Shell {
  open(key: string): void
  /** `day` (YYYY-MM-DD) is the day the log opens at. */
  go(page: string, day?: string): void
  logDay: string | null
  /** Full-screen timer for one problem. */
  focus(key: string): void
  toast(message: string, isError?: boolean): void
  /** Runs an action and shows its error, if any. Returns whether it worked. */
  act(p: Promise<unknown>, done?: string): Promise<boolean>
}
export const ShellContext = createContext<Shell>(null!)
export const useShell = () => useContext(ShellContext)

export const GRADES: [Grade, string, string][] = [
  [1, 'Forgot', 'Couldn’t solve it without the answer'],
  [2, 'Hard', 'Got there with a struggle or a hint'],
  [3, 'Good', 'Solved it with some thought'],
  [4, 'Easy', 'Knew it straight away']
]

export function Difficulty({ p }: { p: Pick<Problem, 'difficulty' | 'rating'> }) {
  if (!p.difficulty && p.rating == null) return null
  return <span className={`pill ${p.difficulty?.toLowerCase() ?? ''}`}>{[p.difficulty, p.rating].filter((x) => x != null).join(' · ')}</span>
}

export function Ring({ value, max, color, size = 112, children }: { value: number; max: number; color: string; size?: number; children: ReactNode }) {
  const r = size / 2 - 5
  const c = 2 * Math.PI * r
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--line)" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeDasharray={c} strokeDashoffset={c * (1 - (max ? Math.min(1, value / max) : 0))} strokeLinecap={value ? 'round' : 'butt'} />
      </svg>
      <div>{children}</div>
    </div>
  )
}

export function Meta({ p, children }: { p: Problem; children?: ReactNode }) {
  return (
    <span className="meta">
      <span>{PLATFORM_LABEL[p.platform]}</span>
      <Difficulty p={p} />
      {p.topic && <span>{p.topic}</span>}
      {children}
    </span>
  )
}

/** A problem as one line: the title opens its panel, extra controls sit on the right. */
export function ProblemRow({ p, done, note, children }: { p: Problem; done?: boolean; note?: ReactNode; children?: ReactNode }) {
  const { open } = useShell()
  return (
    <li className={done ? 'row done' : 'row'}>
      <button className="row-main" onClick={() => open(p.key)}>
        <span className="row-title">
          {done && <span aria-label="Solved">✓ </span>}
          {p.title}
        </span>
        <Meta p={p}>{note}</Meta>
      </button>
      {children && <span className="row-actions">{children}</span>}
    </li>
  )
}

export function OpenLink({ url, children = 'Open' }: { url: string; children?: ReactNode }) {
  const { act } = useShell()
  return (
    <button className="quiet" onClick={() => void act(api.openExternal(url))}>
      {children} ↗
    </button>
  )
}

export function Section({ title, icon, aside, children }: { title: string; icon?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <header className="section-head">
        <h2>
          {icon}
          {title}
        </h2>
        {aside}
      </header>
      {children}
    </section>
  )
}

export function Loading({ error }: { error: string | null }) {
  return <p className={error ? 'notice bad' : 'muted'}>{error ?? 'Loading…'}</p>
}

export function Bar({ name, solved, total, tone }: { name: string; solved: number; total: number; tone?: string }) {
  return (
    <div className="bar" title={`${name}: ${solved} of ${total} solved`}>
      <span>{name}</span>
      <span className="track">
        <span className={tone} style={{ width: `${total ? (100 * solved) / total : 0}%` }} />
      </span>
      <span className="num">
        {solved}/{total}
      </span>
    </div>
  )
}

export const elapsed = (t: Timer) => t.elapsedMs + (t.startedAt == null ? 0 : Date.now() - t.startedAt)
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const pad = (n: number) => String(n).padStart(2, '0')
  return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`
}
/** Re-renders every second while `on`. */
export function useTick(on: boolean): void {
  const [, set] = useState(0)
  useEffect(() => {
    if (!on) return
    const id = setInterval(() => set((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [on])
}

export const shortDate = (t: number | string) =>
  new Date(typeof t === 'string' ? `${t}T00:00` : t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
