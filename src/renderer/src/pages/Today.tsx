import { useEffect, useState } from 'react'
import { Coffee, Compass, ExternalLink, ListChecks, Repeat, SkipForward, Shuffle, Timer } from 'lucide-react'
import { PLATFORM_LABEL } from '../../../shared/types'
import { api, useData, type Result } from '../api'
import { Difficulty, Loading, ProblemRow, Section, plural, shortDate, useShell } from '../ui'

type Pick = Result<'today'>['picks'][number]

function Hero({ pick, place }: { pick: Pick; place: string }) {
  const { act, open, focus } = useShell()
  const { problem: p } = pick
  const { data } = useData(() => api.problem(p.key), [p.key])
  const details = data?.problem.key === p.key ? data.details : null
  return (
    <section className="hero">
      <p className="label"><Coffee size={16} /> Up next · {place}</p>
      <h2>{p.title}</h2>
      <div className="pills">
        <Difficulty p={p} />
        <span className="pill">{PLATFORM_LABEL[p.platform]}</span>
        {p.topic && <span className="pill">{p.topic}</span>}
        {pick.reasons.map((r) => <span key={r} className="pill why">{r}</span>)}
      </div>
      {details?.why && <p className="why-text">Why it matters: {details.why}</p>}
      <div className="buttons">
        <button
          className="primary"
          onClick={() => {
            void act(Promise.all([api.startTimer(p.key), api.openExternal(p.url)]))
            open(p.key)
          }}
        >
          <ExternalLink size={16} /> Solve it
        </button>
        <button onClick={() => focus(p.key)}><Timer size={16} /> Focus</button>
        <button onClick={() => open(p.key)}>Details</button>
        <button className="quiet" onClick={() => void act(api.replacePick(pick.id, false))} title="Get a different problem now. This one can come back in a few days.">
          <Shuffle size={15} /> Swap
        </button>
        <button className="quiet" onClick={() => void act(api.replacePick(pick.id, true))} title="Get a different problem and hide this one for a week.">
          <SkipForward size={15} /> Skip for a week
        </button>
      </div>
    </section>
  )
}

export function Today() {
  const { act, go, open } = useShell()
  const { data, error, reload } = useData(() => api.today())
  const { data: dailies } = useData(() => api.platformDailies())
  const [allDue, setAllDue] = useState(false)

  // Move on to the new day if the window stays open past midnight.
  useEffect(() => {
    const id = setInterval(() => void reload(), 60_000)
    return () => clearInterval(id)
  }, [reload])

  if (!data) return <Loading error={error} />
  const next = data.picks.find((p) => !p.done)
  return (
    <>
      <div className="progress">
        <span className="track"><span style={{ width: `${Math.min(100, (100 * data.doneToday) / data.goal)}%` }} /></span>
        <span>{data.doneToday >= data.goal ? 'Goal reached 🌿' : `${data.doneToday} of ${data.goal} done today`}</span>
      </div>
      {next ? (
        <Hero pick={next} place={`${data.picks.indexOf(next) + 1} of ${data.picks.length}`} />
      ) : (
        !data.waiting && (
          <section className="hero">
            <h2>{data.picks.length ? 'All of today’s problems are done 🌿' : 'No problems left to pick 🎓'}</h2>
            <div className="buttons">
              <button className="primary" onClick={() => void act(api.bonusPick())}>Give me one more</button>
              {data.due.length > 0 && <button onClick={() => go('revision')}>Revise {plural(data.due.length, 'problem')}</button>}
            </div>
          </section>
        )
      )}

      <div className="columns">
        <Section title="Today’s problems" icon={<ListChecks size={18} />}>
          <ul className="rows">{data.picks.map((p) => <ProblemRow key={p.id} p={p.problem} done={p.done} />)}</ul>
          {data.waiting && <p className="muted">Finding a rated problem for you…</p>}
        </Section>
        <Section title="Revision due" icon={<Repeat size={18} />}>
          {data.due.length ? (
            <ul className="rows">
              {(allDue ? data.due : data.due.slice(0, 3)).map((p) => <ProblemRow key={p.key} p={p} note={<span>Due {shortDate(p.due)}</span>} />)}
            </ul>
          ) : (
            <p className="muted">🍃 Nothing to revise today.</p>
          )}
          {data.due.length > 3 && <button className="quiet" onClick={() => setAllDue(!allDue)}>{allDue ? 'Show fewer' : `Show all ${data.due.length}`}</button>}
        </Section>
      </div>

      {dailies && (
        <Section title="From around the web" icon={<Compass size={18} />}>
          <div className="platforms">
            {dailies.problems.map((p) => (
              <div key={p.key} className="inset">
                <p className="eyebrow">{PLATFORM_LABEL[p.platform]} problem of the day</p>
                <button className="link serif" onClick={() => open(p.key)}>{p.solved && '✓ '}{p.title}</button>
                <div className="pills">
                  <Difficulty p={p} />
                  <button className="quiet" onClick={() => void act(api.openExternal(p.url))}>Open ↗</button>
                </div>
              </div>
            ))}
          </div>
          {dailies.errors.map((e) => <p key={e} className="notice">{e}</p>)}
        </Section>
      )}
    </>
  )
}
