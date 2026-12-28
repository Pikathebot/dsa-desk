import { useState } from 'react'
import { PLATFORM_LABEL } from '../../../shared/types'
import { api, useData } from '../api'
import { Bar, Loading, ProblemRow, Section, plural, shortDate, useShell } from '../ui'

/** One platform per chart, because their rating scales can't be compared. */
function Rating({ name, points }: { name: string; points: { t: number; rating: number }[] }) {
  const [at, setAt] = useState<number | null>(null)
  const [w, h] = [300, 90]
  const xs = points.map((p) => p.t)
  const ys = points.map((p) => p.rating)
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const x = (t: number) => 6 + ((t - x0) / (x1 - x0 || 1)) * (w - 12)
  const y = (r: number) => h - 8 - ((r - y0) / (y1 - y0 || 1)) * (h - 16)
  const p = points[at ?? points.length - 1]
  return (
    <figure className="card">
      <figcaption>
        {name} <strong>{p.rating}</strong> <span className="muted">{shortDate(p.t)} · range {y0}–{y1}</span>
      </figcaption>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        role="img"
        aria-label={`${name} rating from ${ys[0]} to ${ys.at(-1)}, highest ${y1}`}
        onMouseLeave={() => setAt(null)}
        onMouseMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          const mx = ((e.clientX - box.left) / box.width) * w
          setAt(points.reduce((best, q, i) => (Math.abs(x(q.t) - mx) < Math.abs(x(points[best].t) - mx) ? i : best), 0))
        }}
      >
        {at != null && <line x1={x(p.t)} x2={x(p.t)} y1={0} y2={h} className="cross" />}
        <polyline points={points.map((q) => `${x(q.t)},${y(q.rating)}`).join(' ')} />
        <circle cx={x(p.t)} cy={y(p.rating)} r={4} />
      </svg>
    </figure>
  )
}

export function Stats() {
  const { go } = useShell()
  const { data, error } = useData(() => api.stats())
  if (!data) return <Loading error={error} />
  const { plan } = data
  return (
    <>
      <div className="tiles">
        <div><strong>{data.solvedTotal}</strong>solved in total</div>
        <div><strong>{data.streak}</strong>day streak (best {data.longestStreak})</div>
        <div><strong>{data.reviews}</strong>revisions{data.remembered != null && `, ${Math.round(data.remembered * 100)}% remembered`}</div>
        <div><strong>{Math.round(data.minutes / 60)}</strong>hours timed</div>
      </div>
      <Section title="Study plan" aside={<button className="quiet" onClick={() => go('settings')}>Change target date or track</button>}>
        {plan.remaining === 0 ? (
          <p>You’ve finished every problem on this track. Pick a bigger one in Settings.</p>
        ) : (
          <>
            <p>
              <strong>{plan.total - plan.remaining} of {plan.total}</strong> done.{' '}
              {plan.daysLeft ? `${plural(plan.daysLeft, 'day')} left, so aim for about ${plan.perDay} sheet problems a day.` : 'Set a target date in Settings to get a daily pace.'}{' '}
              {plan.projected && `At your pace over the last two weeks, you’d finish around ${shortDate(plan.projected)}.`}
            </p>
            {plan.weeks.slice(0, 8).map((w, i) => (
              <details key={w.start}>
                <summary>
                  {i === 0 ? `This week · ${plan.thisWeek.length - w.problems.length} of ${plan.thisWeek.length} done` : `Week of ${shortDate(w.start)} · ${plural(w.problems.length, 'problem')}`}
                  {w.problems.length > 0 && ` · ${[...new Set(w.problems.map((p) => p.topic))].join(', ')}`}
                </summary>
                <ul className="rows">
                  {w.problems.map((p) => (
                    <ProblemRow key={p.no} p={{ key: `lc:${p.slug}`, platform: 'leetcode', title: p.title, url: p.url, difficulty: p.difficulty, rating: null, topic: p.topic, guideNo: p.no }} />
                  ))}
                </ul>
              </details>
            ))}
            {plan.weeks.length > 8 && <p className="muted">And {plural(plan.weeks.length - 8, 'more week')} after that.</p>}
          </>
        )}
      </Section>

      <div className="columns">
        <Section title="By topic">{data.topics.map((t) => <Bar key={t.name} {...t} />)}</Section>
        <div>
          <Section title="By difficulty">{data.difficulty.map((t) => <Bar key={t.name} {...t} />)}</Section>
          {data.companies.length > 0 && <Section title="Target companies">{data.companies.map((t) => <Bar key={t.name} {...t} />)}</Section>}
          <Section title="Platforms">
            <table>
              <thead><tr><th>Platform</th><th>Solved</th><th>Rating</th><th>Best</th></tr></thead>
              <tbody>
                {data.platforms.map((p) => (
                  <tr key={p.platform}>
                    <td>{PLATFORM_LABEL[p.platform]}</td>
                    <td className="num">{p.solved}</td>
                    <td className="num">{p.rating ?? '–'}</td>
                    <td className="num">{p.maxRating ?? '–'}</td>
                  </tr>
                ))}
                {data.skillrack?.totals && (
                  <tr>
                    <td>SkillRack</td>
                    <td className="num">{data.skillrack.totals.solved}</td>
                    <td className="num">–</td>
                    <td className="num">–</td>
                  </tr>
                )}
              </tbody>
            </table>
          </Section>
        </div>
      </div>
      {data.ratings.length > 0 && (
        <Section title="Contest ratings">
          <div className="columns">{data.ratings.map((r) => <Rating key={r.platform} name={PLATFORM_LABEL[r.platform]} points={r.points} />)}</div>
        </Section>
      )}
    </>
  )
}
