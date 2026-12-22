import { useDeferredValue, useMemo, useState } from 'react'
import { PLATFORMS, PLATFORM_LABEL } from '../../../shared/types'
import { api, useData } from '../api'
import { Loading, ProblemRow, plural, shortDate } from '../ui'

const PAGE = 100

export function Problems() {
  const { data, error } = useData(() => api.problems())
  const [text, setText] = useState('')
  const [platform, setPlatform] = useState('')
  const [topic, setTopic] = useState('')
  const [status, setStatus] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const query = useDeferredValue(text.trim().toLowerCase())

  const topics = useMemo(() => [...new Set(data?.map((p) => p.topic).filter((t) => t != null))].sort(), [data])
  const shown = useMemo(
    () =>
      (data ?? []).filter(
        (p) =>
          (!query || p.title.toLowerCase().includes(query) || p.topic?.toLowerCase().includes(query)) &&
          (!platform || p.platform === platform) &&
          (!topic || p.topic === topic) &&
          (!status || (status === 'track' ? p.inTrack && !p.solved : status === 'target' ? p.company && !p.solved : p.solved === (status === 'solved')))
      ),
    [data, query, platform, topic, status]
  )
  const pick = (set: (v: string) => void) => (e: { target: { value: string } }) => {
    set(e.target.value)
    setLimit(PAGE)
  }
  return (
    <>
      <div className="filters">
        <input id="search" type="search" placeholder="Search problems ( / )" aria-label="Search problems" value={text} onChange={pick(setText)} />
        <select aria-label="Platform" value={platform} onChange={pick(setPlatform)}>
          <option value="">All platforms</option>
          {PLATFORMS.map((p) => (
            <option key={p} value={p}>
              {PLATFORM_LABEL[p]}
            </option>
          ))}
        </select>
        <select aria-label="Topic" value={topic} onChange={pick(setTopic)}>
          <option value="">All topics</option>
          {topics.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select aria-label="Status" value={status} onChange={pick(setStatus)}>
          <option value="">Solved and unsolved</option>
          <option value="solved">Solved</option>
          <option value="unsolved">Unsolved</option>
          <option value="track">Unsolved on my track</option>
          <option value="target">Unsolved at my companies</option>
        </select>
      </div>
      {data ? <p className="muted">{plural(shown.length, 'problem')}</p> : <Loading error={error} />}
      <ul className="rows">
        {shown.slice(0, limit).map((p) => (
          <ProblemRow
            key={p.key}
            p={p}
            done={p.solved}
            note={
              <>
                {p.company && <span>Asked at {p.company}</span>}
                {p.lastAt && <span>{shortDate(p.lastAt)}</span>}
              </>
            }
          />
        ))}
      </ul>
      {shown.length > limit && <button onClick={() => setLimit(limit + PAGE)}>Show more</button>}
    </>
  )
}
