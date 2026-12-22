import { useEffect, useRef, useState } from 'react'
import type { Grade, Note } from '../../shared/types'
import { Chat } from './Chat'
import { MistakeForm } from './MistakeForm'
import { api, useData } from './api'
import { GRADES, Loading, Meta, OpenLink, clock, elapsed, plural, shortDate, useShell, useTick } from './ui'

export function ProblemPanel({ id, close }: { id: string; close: () => void }) {
  const { act, focus } = useShell()
  const { data, error } = useData(() => api.problem(id), [id])
  const { data: timer } = useData(() => api.timer(), [id])
  const mine = timer?.key === id ? timer : null
  useTick(mine?.startedAt != null)
  const [minutes, setMinutes] = useState('')
  const [note, setNote] = useState<Note | null>(null)
  const [logging, setLogging] = useState(false)
  const panel = useRef<HTMLElement>(null)

  useEffect(() => {
    panel.current?.focus()
  }, [])
  useEffect(() => {
    if (data && !note) setNote(data.note)
  }, [data, note])

  // Save shortly after typing stops, and at once when the panel or window closes.
  const pending = useRef<Note | null>(null)
  const flush = useRef(() => {
    if (pending.current) void act(api.saveNote(id, pending.current))
    pending.current = null
  }).current
  useEffect(() => {
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [flush])
  useEffect(() => {
    const t = setTimeout(flush, 500)
    return () => clearTimeout(t)
  }, [note, flush])
  const edit = (patch: Partial<Note>) => {
    const next = { ...note!, ...patch }
    pending.current = next
    setNote(next)
  }

  const solved = data?.history.some((e) => e.kind === 'solve')
  const due = data?.due != null && data.due <= Date.now()
  const record = (grade: Grade) => {
    const spent = minutes ? Number(minutes) : mine ? Math.max(1, Math.round(elapsed(mine) / 60_000)) : null
    void act(api.record(id, solved ? 'review' : 'solve', grade, spent), solved ? 'Revision saved' : 'Solved. Nice work').then((ok) => ok && setMinutes(''))
  }
  const d = data?.details
  return (
    <aside className="panel" ref={panel} tabIndex={-1} aria-label="Problem">
      <button className="close" onClick={close} aria-label="Close">
        ✕
      </button>
      {!data || !note ? (
        <Loading error={error} />
      ) : (
        <>
          <h2>{data.problem.title}</h2>
          <Meta p={data.problem} />
          <div className="buttons">
            <OpenLink url={data.problem.url}>Open problem</OpenLink>
            {mine ? (
              <button onClick={() => void act(mine.startedAt == null ? api.startTimer(id) : api.pauseTimer())}>
                {mine.startedAt == null ? 'Resume' : 'Pause'} <span className="num">{clock(elapsed(mine))}</span>
              </button>
            ) : (
              <button onClick={() => void act(api.startTimer(id))}>Start timer</button>
            )}
            <button onClick={() => focus(id)}>Focus mode</button>
          </div>

          <div className="card">
            <h3>{solved ? (due ? 'Revision due: how did it go?' : 'Revise again: how did it go?') : 'Mark as solved: how did it go?'}</h3>
            <div className="buttons grades">
              {GRADES.map(([g, label, hint]) => (
                <button key={g} title={hint} onClick={() => record(g)}>
                  {label}
                </button>
              ))}
              <label className="inline">
                Minutes
                <input type="number" min={1} max={999} value={minutes} placeholder={mine ? String(Math.max(1, Math.round(elapsed(mine) / 60_000))) : '–'} onChange={(e) => setMinutes(e.target.value)} />
              </label>
            </div>
            {data.due != null && (
              <p className="muted">
                Next revision: {shortDate(data.due)}{' '}
                <button className="quiet" onClick={() => void act(api.stopRevising(id), 'Removed from revision')}>
                  Stop revising
                </button>
              </p>
            )}
          </div>

          {d && (
            <details>
              <summary>Study guide (spoilers)</summary>
              <dl>
                {([['Pattern', d.pattern], ['Key idea', d.concept], ['Why it matters', d.why], ['Know first', d.prereqs], ['Approach', d.approach], ['Insight', d.insight], ['Common mistake', d.mistake], ['Variation', d.variation], ['Asked at', d.companies?.join(', ')]] as const).map(
                  ([k, v]) =>
                    v && (
                      <div key={k}>
                        <dt>{k}</dt>
                        <dd>{v}</dd>
                      </div>
                    )
                )}
              </dl>
            </details>
          )}

          <details open={!!(note.note || note.solution)}>
            <summary>Notes and solution</summary>
            <label>
              Notes
              <textarea rows={4} value={note.note} onChange={(e) => edit({ note: e.target.value })} />
            </label>
            <label>
              My solution
              <textarea className="code" rows={10} spellCheck={false} value={note.solution} onChange={(e) => edit({ solution: e.target.value })} />
            </label>
            <p className="muted">Saved as you type.</p>
          </details>

          <details open={data.mistakes.length > 0}>
            <summary>Mistakes ({data.mistakes.length})</summary>
            {data.mistakes.map((m) => (
              <p key={m.id}>
                {m.mistake} {m.avoid && <span className="muted">Next time: {m.avoid}</span>}
              </p>
            ))}
            {logging ? <MistakeForm problem={data.problem} done={() => setLogging(false)} /> : <button onClick={() => setLogging(true)}>Log a mistake</button>}
          </details>

          <details>
            <summary>AI tutor</summary>
            <Chat id={id} code={note.solution} />
          </details>

          {data.history.length > 0 && (
            <details>
              <summary>History ({data.history.length})</summary>
              <ul className="plain">
                {data.history.map((e) => (
                  <li key={`${e.kind}${e.at}`}>
                    {e.kind === 'solve' ? 'Solved' : 'Revised'} {e.dated ? shortDate(e.at) : '(date unknown)'}
                    {e.grade && ` · ${GRADES[e.grade - 1][1]}`}
                    {e.minutes && ` · ${plural(e.minutes, 'minute')}`}
                  </li>
                ))}
              </ul>
              <button className="quiet" onClick={() => void act(api.unmark(id), 'Marked as unsolved')} title="Removes this history. Synced solves come back with the next sync.">
                Mark as unsolved
              </button>
            </details>
          )}
        </>
      )}
    </aside>
  )
}
