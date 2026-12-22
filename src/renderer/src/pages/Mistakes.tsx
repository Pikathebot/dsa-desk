import { useState } from 'react'
import { Chat } from '../Chat'
import { MistakeForm } from '../MistakeForm'
import { api, useData } from '../api'
import { Loading, Section, shortDate, useShell } from '../ui'

export function Mistakes() {
  const { act, open } = useShell()
  const { data, error } = useData(() => api.mistakes())
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const [deleting, setDeleting] = useState<number | null>(null)
  if (!data) return <Loading error={error} />
  return (
    <>
      {editing === 'new' ? <MistakeForm done={() => setEditing(null)} /> : <button className="primary" onClick={() => setEditing('new')}>Log a mistake</button>}
      {!data.length && <p className="muted">Nothing logged yet. Writing down why a problem went wrong is the quickest way to stop repeating it.</p>}
      {data.map((m) =>
        editing === m.id ? (
          <MistakeForm key={m.id} edit={m} done={() => setEditing(null)} />
        ) : (
          <article key={m.id} className="card">
            <h3>{m.problemKey ? <button className="link" onClick={() => open(m.problemKey!)}>{m.title}</button> : m.title}</h3>
            <p>{m.mistake}</p>
            <dl>
              {([['Why', m.why], ['Key idea', m.insight], ['Pattern', m.pattern], ['Next time', m.avoid]] as const).map(([k, v]) => v && (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <div className="buttons">
              <span className="muted">{shortDate(m.createdAt)}</span>
              <button className="quiet" onClick={() => setEditing(m.id)}>Edit</button>
              {deleting === m.id ? (
                <>
                  <button onClick={() => void act(api.deleteMistake(m.id), 'Mistake deleted')}>Delete for good</button>
                  <button className="quiet" onClick={() => setDeleting(null)}>Keep</button>
                </>
              ) : (
                <button className="quiet" onClick={() => setDeleting(m.id)}>Delete</button>
              )}
            </div>
          </article>
        )
      )}
      {data.length > 1 && (
        <Section title="Ask the tutor about your mistakes">
          <Chat id="mistakes" />
        </Section>
      )}
    </>
  )
}
