import { useEffect, useRef, useState } from 'react'
import { api, useData } from './api'

const COLORS = ['--sage', '--peach', '--butter', '--lavender', '--sage-deep']

/** Falling leaves when the daily goal is reached. */
export function Celebrate() {
  const { data } = useData(() => api.progress())
  const [on, setOn] = useState(false)
  const done = data && data.doneToday >= data.goal
  const before = useRef<boolean | null>(null)
  useEffect(() => {
    if (done == null) return
    if (done && before.current === false) setOn(true)
    before.current = done
  }, [done])
  useEffect(() => {
    if (!on) return
    const id = setTimeout(() => setOn(false), 4500)
    return () => clearTimeout(id)
  }, [on])
  if (!on) return null
  return (
    <div className="celebrate" role="status">
      {Array.from({ length: 24 }, (_, i) => (
        <svg key={i} viewBox="0 0 20 20" style={{ left: `${(i * 37) % 100}%`, color: `var(${COLORS[i % 5]})`, animationDelay: `${(i % 12) * 0.12}s`, animationDuration: `${3 + (i % 5) * 0.2}s` }}>
          <path d="M10 1 C 17 5, 17 14, 10 19 C 3 14, 3 5, 10 1 Z" fill="currentColor" />
        </svg>
      ))}
      <p>🌿 Daily goal complete. Lovely work.</p>
    </div>
  )
}
