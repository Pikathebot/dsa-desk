import { Building2 } from 'lucide-react'
import { api, useData } from '../api'
import { Loading, ProblemRow, Ring, Section, plural, useShell } from '../ui'

export function Companies() {
  const { go } = useShell()
  const { data, error } = useData(() => api.companyPrep())
  const { data: settings } = useData(() => api.getSettings())
  if (!data || !settings) return <Loading error={error} />
  return (
    <>
      <p>
        {settings.targetCompanies.length ? 'Your target companies.' : 'These are asked about most. Choose your own to shape your daily problems.'}{' '}
        <button onClick={() => go('settings')}>Choose companies</button>
      </p>
      <div className="columns">
        {data.map((c) => (
          <Section key={c.name} title={c.name} icon={<Building2 size={18} />}>
            <div className="ready">
              <Ring size={84} value={c.solved} max={c.total} color="var(--sage)">
                <strong>{Math.round((100 * c.solved) / c.total)}<small>%</small></strong>
              </Ring>
              <p>
                {c.solved} of {c.total} solved
                <br />
                <span className="muted">{c.mustDo ? `${plural(c.mustDo, 'must-do problem')} left` : 'All must-do problems done 🌿'}</span>
              </p>
            </div>
            <ul className="rows">{c.next.map((p) => <ProblemRow key={p.key} p={p} />)}</ul>
          </Section>
        ))}
      </div>
    </>
  )
}
