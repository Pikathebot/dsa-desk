import { useState } from 'react'
import { api, useData } from '../api'
import { Loading, OpenLink, ProblemRow, Section, clock, shortDate, useShell, useTick } from '../ui'

export function Practice() {
  const { act } = useShell()
  const { data, error } = useData(() => api.mocks())
  const { data: upsolve } = useData(() => api.upsolve())
  const [choice, setChoice] = useState('set:1')
  const [minutes, setMinutes] = useState(60)
  useTick(!!data?.active)
  if (!data) return <Loading error={error} />
  const { active } = data
  const left = active ? active.startedAt + active.durationMin * 60_000 - Date.now() : 0
  const start = () => {
    const value = choice.slice(choice.indexOf(':') + 1)
    void act(api.startMock(choice.startsWith('set:') ? { set: Number(value) } : { company: value }, minutes))
  }
  return (
    <>
      <Section title="Mock interview">
        {active ? (
          <div className="card">
            <h3>
              {active.name} · <span className="num">{left > 0 ? clock(left) : 'Time’s up'}</span>
            </h3>
            <ul className="rows">
              {active.problems.map((p) => (
                <ProblemRow key={p.key} p={{ ...p, topic: null }} done={p.solved}>
                  <OpenLink url={p.url} />
                </ProblemRow>
              ))}
            </ul>
            <p className="muted">Topics are hidden. Open a problem here to mark it solved, or let sync pick it up.</p>
            <button onClick={() => void act(api.finishMock(active.id))}>Finish</button>
          </div>
        ) : (
          <div className="filters">
            <select aria-label="Interview set" value={choice} onChange={(e) => setChoice(e.target.value)}>
              {data.sets.map((s) => (
                <option key={s.id} value={`set:${s.id}`}>
                  {s.name}
                </option>
              ))}
              {data.targets.map((c) => (
                <option key={c} value={`company:${c}`}>
                  Asked at {c}
                </option>
              ))}
            </select>
            <select aria-label="Length" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
              {[45, 60, 90, 120].map((m) => (
                <option key={m} value={m}>
                  {m} minutes
                </option>
              ))}
            </select>
            <button className="primary" onClick={start}>
              Start
            </button>
          </div>
        )}
        {data.past.length > 0 && (
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Interview</th>
                <th>Solved</th>
              </tr>
            </thead>
            <tbody>
              {data.past.map((m) => (
                <tr key={m.id}>
                  <td>{shortDate(m.startedAt)}</td>
                  <td>{m.name}</td>
                  <td className="num">
                    {m.problems.filter((p) => p.solved).length}/{m.problems.length}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
      <Section title="Finish your contests">
        <p className="muted">Unsolved problems from your last ten Codeforces and AtCoder contests, within reach of your rating.</p>
        {upsolve?.length ? (
          <ul className="rows">
            {upsolve.map((p) => (
              <ProblemRow key={p.key} p={p}>
                <OpenLink url={p.url} />
              </ProblemRow>
            ))}
          </ul>
        ) : (
          <p>Nothing here yet. Problems appear after you take part in a contest and sync.</p>
        )}
      </Section>
    </>
  )
}
