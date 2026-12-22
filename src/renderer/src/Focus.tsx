import { useState } from 'react'
import { Check, ExternalLink, Pause, Play, X } from 'lucide-react'
import { api, useData } from './api'
import { Difficulty, Ring, clock, elapsed, useShell, useTick } from './ui'

const LENGTHS = [25, 45, 60]

/** A distraction-free view of the running timer. Leaving it keeps the timer going. */
export function Focus({ id, close }: { id: string; close: () => void }) {
  const { act, open } = useShell()
  const { data } = useData(() => api.problem(id), [id])
  const { data: timer } = useData(() => api.timer(), [id])
  const [minutes, setMinutes] = useState(45)
  useTick(timer?.startedAt != null)
  if (!data) return <div className="focus" />
  const spent = timer?.key === id ? elapsed(timer) : 0
  const left = minutes * 60_000 - spent
  const running = timer?.key === id && timer.startedAt != null
  return (
    <div className="focus" role="dialog" aria-label="Focus mode">
      <button className="quiet leave" onClick={close}>
        <X size={16} /> Leave focus
      </button>
      <p className="eyebrow">Focus mode</p>
      <h1>{data.problem.title}</h1>
      <span className="meta">
        <Difficulty p={data.problem} />
      </span>
      <Ring size={280} value={spent} max={minutes * 60_000} color={left < 0 ? 'var(--peach)' : 'var(--sage)'}>
        <strong className="big-clock">
          {left < 0 && '+'}
          {clock(Math.abs(left))}
        </strong>
        <span className="muted">{left < 0 ? 'past your time, maybe ask for a hint' : running ? 'stay with it' : 'paused'}</span>
      </Ring>
      <div className="buttons">
        <button onClick={() => void act(running ? api.pauseTimer() : api.startTimer(id))}>
          {running ? <Pause size={16} /> : <Play size={16} />} {running ? 'Pause' : 'Resume'}
        </button>
        <button onClick={() => void act(api.openExternal(data.problem.url))}>
          <ExternalLink size={16} /> Open problem
        </button>
        <button
          className="primary"
          onClick={() => {
            close()
            open(id)
          }}
        >
          <Check size={16} /> Solved it
        </button>
      </div>
      <div className="segmented" role="radiogroup" aria-label="Length">
        {LENGTHS.map((m) => (
          <button key={m} role="radio" aria-checked={m === minutes} onClick={() => setMinutes(m)}>
            {m} min
          </button>
        ))}
      </div>
    </div>
  )
}
