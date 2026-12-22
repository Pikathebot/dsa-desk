import { useState } from 'react'
import { googleCalendarUrl } from '../../../shared/calendar'
import { PLATFORM_LABEL } from '../../../shared/types'
import { api, useData } from '../api'
import { Loading, OpenLink, useShell } from '../ui'

export function Contests() {
  const { act } = useShell()
  const { data, error, reload } = useData(() => api.contests())
  const [busy, setBusy] = useState(false)
  if (!data) return <Loading error={error} />
  return (
    <>
      <button
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          await act(api.contests(true).then(reload))
          setBusy(false)
        }}
      >
        {busy ? 'Refreshing…' : 'Refresh'}
      </button>
      {data.errors.map((e) => (
        <p key={e} className="notice">{e}</p>
      ))}
      {!data.contests.length && <p className="muted">No contests in the next three weeks on the platforms you follow.</p>}
      <ul className="rows">
        {data.contests.map((c) => (
          <li key={c.id} className="row">
            <div className="row-main">
              <span className="row-title">{c.name}</span>
              <span className="meta">
                <span>{PLATFORM_LABEL[c.platform]}</span>
                <span>{c.start <= Date.now() ? 'Running now' : new Date(c.start).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
                <span>{Math.floor(c.durationMin / 60)} h{c.durationMin % 60 ? ` ${c.durationMin % 60} min` : ''}</span>
              </span>
            </div>
            <span className="row-actions">
              <OpenLink url={c.url} />
              <OpenLink url={googleCalendarUrl(c)}>Add to calendar</OpenLink>
            </span>
          </li>
        ))}
      </ul>
    </>
  )
}
