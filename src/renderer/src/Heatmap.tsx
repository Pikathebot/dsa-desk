import { useState } from 'react'
import { parseDateKey } from '../../shared/dates'
import { plural, shortDate, useShell } from './ui'

interface Day {
  day: string
  count: number
}
const level = (n: number) => (n === 0 ? 0 : n === 1 ? 1 : n <= 3 ? 2 : n <= 5 ? 3 : 4)

/** A year of days in weekly columns, starting on Monday. */
export function Heatmap({ days }: { days: Day[] }) {
  const { go } = useShell()
  const [hover, setHover] = useState<Day | null>(null)
  const pad = (parseDateKey(days[0].day).getDay() + 6) % 7
  const total = days.reduce((a, d) => a + d.count, 0)
  return (
    <>
      <div className="heatmap" role="img" aria-label={`${total} problems on ${days.filter((d) => d.count).length} days in the last year`} onMouseLeave={() => setHover(null)}>
        {days.map((d, i) =>
          d.day.endsWith('-01') ? (
            <span key={d.day} style={{ gridColumn: `${Math.floor((i + pad) / 7) + 1} / span 4`, gridRow: 1 }}>
              {parseDateKey(d.day).toLocaleDateString(undefined, { month: 'short' })}
            </span>
          ) : null
        )}
        {days.map((d, i) => (
          <i key={d.day} data-level={level(d.count)} style={{ gridColumn: Math.floor((i + pad) / 7) + 1, gridRow: ((i + pad) % 7) + 2 }} onMouseEnter={() => setHover(d)} onClick={d.count ? () => go('log', d.day) : undefined} />
        ))}
      </div>
      <div className="heat-foot">
        <span>{hover ? `${shortDate(hover.day)}: ${plural(hover.count, 'problem')}` : `${plural(total, 'problem')} in the last year, revisions included`}</span>
        <span className="heat-key">
          less {[0, 1, 2, 3, 4].map((n) => <i key={n} data-level={n} />)} more
        </span>
      </div>
    </>
  )
}
