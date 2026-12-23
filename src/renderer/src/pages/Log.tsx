import { useEffect, useMemo, useState } from 'react'
import { parseDateKey } from '../../../shared/dates'
import { api, useData, type Result } from '../api'
import { Loading, ProblemRow, Section, plural, shortDate, useShell } from '../ui'

const PAGE = 30
type Day = { entries: Result<'log'>['entries']; skillrack?: Result<'log'>['skillrack'][number] }
const time = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
const weekday = (day: string) => parseDateKey(day).toLocaleDateString(undefined, { weekday: 'long' })

export function Log() {
  const { logDay } = useShell()
  const { data, error } = useData(() => api.log())
  const [limit, setLimit] = useState(PAGE)
  const days = useMemo(() => {
    const map = new Map<string, Day>()
    const at = (day: string) => map.get(day) ?? map.set(day, { entries: [] }).get(day)!
    for (const e of data?.entries ?? []) at(e.day).entries.push(e)
    for (const s of data?.skillrack ?? []) at(s.day).skillrack = s
    return [...map].sort(([a], [b]) => b.localeCompare(a))
  }, [data])
  const loaded = data != null
  useEffect(() => {
    if (loaded && logDay) document.getElementById(`log-${logDay}`)?.scrollIntoView()
  }, [loaded, logDay])

  if (!data) return <Loading error={error} />
  if (!days.length) return <p className="muted">Nothing here yet. Problems you solve or revise will show up under their day.</p>
  // A day opened from the heatmap may be far back; the days after it let it scroll to the top.
  const count = Math.max(limit, days.findIndex(([day]) => day === logDay) + PAGE)
  return (
    <>
      {days.slice(0, count).map(([day, { entries, skillrack }]) => (
        <div key={day} id={`log-${day}`}>
          <Section title={`${weekday(day)}, ${shortDate(day)}`} aside={<span className="muted">{plural(new Set(entries.map((e) => e.key)).size + (skillrack?.solved ?? 0), 'problem')}</span>}>
            <ul className="rows">
              {skillrack && (
                <li className="row">
                  <span className="row-main">
                    <span className="row-title">SkillRack: +{skillrack.solved} solved</span>
                    <span className="meta"><span>synced {time(skillrack.at)}</span></span>
                  </span>
                </li>
              )}
              {entries.map((e) => (
                <ProblemRow
                  key={`${e.kind} ${e.key}`}
                  p={e}
                  note={
                    <>
                      <span>{e.kind === 'review' ? 'Revised' : 'Solved'}</span>
                      {/* GeeksforGeeks gives no solve time, so a synced solve carries the time of the sync. */}
                      <span>{e.platform === 'gfg' && e.source === 'sync' ? `synced ${time(e.at)}` : time(e.at)}</span>
                      {e.minutes != null && <span>{e.minutes} min</span>}
                    </>
                  }
                />
              ))}
            </ul>
          </Section>
        </div>
      ))}
      {days.length > count && <button onClick={() => setLimit(count + PAGE)}>Show more</button>}
    </>
  )
}
