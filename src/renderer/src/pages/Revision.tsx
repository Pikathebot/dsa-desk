import { dateKey, daysBetween } from '../../../shared/dates'
import { api, useData } from '../api'
import { GRADES, Loading, OpenLink, ProblemRow, Section, plural, shortDate, useShell } from '../ui'

export function Revision() {
  const { act } = useShell()
  const { data, error } = useData(() => api.revisions())
  if (!data) return <Loading error={error} />
  const today = dateKey()
  const due = data.filter((c) => dateKey(c.due) <= today)
  const later = data.filter((c) => dateKey(c.due) > today)
  if (!data.length) return <p className="muted">Nothing to revise yet. Problems you solve are added here, and come back just before you’d forget them.</p>
  return (
    <>
      <Section title={due.length ? `Due now (${due.length})` : 'Nothing due today'}>
        <p className="muted">Try each problem again from memory, then say how it went. That decides when you see it next.</p>
        <ul className="rows">
          {due.map((c) => {
            const late = daysBetween(dateKey(c.due), today)
            return (
              <ProblemRow key={c.key} p={c} note={<span>{late ? `${plural(late, 'day')} late` : 'Due today'}</span>}>
                <OpenLink url={c.url} />
                {GRADES.map(([g, label, hint]) => (
                  <button key={g} title={hint} onClick={() => void act(api.record(c.key, 'review', g, null), 'Revision saved')}>
                    {label}
                  </button>
                ))}
              </ProblemRow>
            )
          })}
        </ul>
      </Section>
      {later.length > 0 && (
        <Section title={`Coming up (${later.length})`}>
          <ul className="rows">
            {later.slice(0, 50).map((c) => (
              <ProblemRow key={c.key} p={c} note={<span>{shortDate(c.due)}</span>} />
            ))}
          </ul>
          {later.length > 50 && <p className="muted">And {later.length - 50} more after that.</p>}
        </Section>
      )}
    </>
  )
}
