import { ArrowRight, CalendarCheck, CalendarDays, Flame, HeartHandshake, Link2, Mountain, Target } from 'lucide-react'
import { DAY_MS } from '../../../shared/dates'
import { PLATFORM_LABEL } from '../../../shared/types'
import { Heatmap } from '../Heatmap'
import { StreakPlant } from '../StreakPlant'
import { api, useData, type Result } from '../api'
import { Bar, Loading, Ring, Section, plural, shortDate, useShell } from '../ui'

function greeting(name: string): [string, string] {
  const h = new Date().getHours()
  const who = name && `, ${name}`
  if (h < 5) return [`Burning the midnight oil${who}?`, '🌙 Quiet hours are great for deep work. Don’t forget to sleep.']
  if (h < 12) return [`Good morning${who}`, '☀️ A fresh mind is the best debugger.']
  if (h < 17) return [`Good afternoon${who}`, '🍵 Tea, one problem, then a stretch.']
  return [`Good evening${who}`, '☕ Focus time. One more pattern before the day ends.']
}

function ago(t: number | null): string {
  if (!t) return 'not synced yet'
  const min = Math.round((Date.now() - t) / 60_000)
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.round(min / 60)} h ago` : shortDate(t)
}

function Week({ week }: { week: Result<'stats'>['week'] }) {
  const { now, before, weak, repeated, mistakes, focus } = week
  const figures = [['Solved', now.solved, before.solved], ['Revised', now.revised, before.revised], ['Active days', now.activeDays, before.activeDays]] as const
  return (
    <Section title="Your week" icon={<CalendarCheck size={18} />} aside={<span className="muted">Last 7 days</span>}>
      <div className="week">
        {figures.map(([label, n, was]) => (
          <div key={label} className="inset">
            <p className="label">{label}</p>
            <p className="figure">{n}</p>
            <small className="muted">{n === was ? 'same as' : `${Math.abs(n - was)} ${n > was ? 'more' : 'fewer'} than`} the week before</small>
          </div>
        ))}
      </div>
      {weak.length > 0 && <p><span className="muted">Went badly lately:</span> {weak.join(', ')}</p>}
      {mistakes > 0 && (
        <p>
          <span className="muted">Mistakes logged:</span> {mistakes}
          {repeated.length > 0 && `. More than once: ${repeated.map((r) => `${r.name} (${r.count})`).join(', ')}`}
        </p>
      )}
      {focus && <p><span className="muted">Focus for the next week:</span> <strong>{focus}</strong></p>}
    </Section>
  )
}

export function Dashboard() {
  const { go } = useShell()
  const { data, error } = useData(() => api.stats())
  const { data: settings } = useData(() => api.getSettings())
  const { data: info } = useData(() => api.info())
  if (!data || !settings || !info) return <Loading error={error} />
  const [hello, vibe] = greeting(settings.name)
  const { plan, skillrack } = data
  const week = plan.weeks[0]
  const topics = week && ([...new Set(week.problems.map((p) => p.topic))].join(', ') || 'Done for this week 🌿')
  const thought = info.guideTopics[Math.floor(Date.now() / DAY_MS) % info.guideTopics.length]
  // Topics already started come first; an untouched one isn't a weakness yet.
  const open = data.topics.filter((t) => t.solved < t.total)
  const started = open.filter((t) => t.solved > 0)
  const weak = (started.length >= 3 ? started : open).sort((a, b) => a.solved / a.total - b.solved / b.total).slice(0, 3)
  return (
    <>
      <header className="page-head">
        <div>
          <h1>{hello}</h1>
          <p>{vibe}</p>
        </div>
        <button className="primary" onClick={() => go('today')}>
          Today’s problems <ArrowRight size={16} />
        </button>
      </header>

      <div className="trio">
        <section>
          <StreakPlant streak={data.streak} active={data.doneToday > 0} />
          <div>
            <p className="label"><Flame size={14} /> Streak</p>
            <p className="figure">{data.streak} <small>{data.streak === 1 ? 'day' : 'days'}</small></p>
            <p className="muted">{data.streak && !data.doneToday ? 'Water it today to keep it growing' : `Longest: ${plural(data.longestStreak, 'day')}`}</p>
          </div>
        </section>
        <section>
          <Ring value={data.doneToday} max={data.goal} color={data.doneToday >= data.goal ? 'var(--sage)' : 'var(--butter)'}>
            <strong>{data.doneToday}<small>/{data.goal}</small></strong>
            <span className="muted">today</span>
          </Ring>
          <div>
            <p className="label"><Target size={14} /> Daily goal</p>
            <p className="serif">{data.doneToday >= data.goal ? 'Done for today 🌿' : `${plural(data.goal - data.doneToday, 'problem')} to go`}</p>
            <p className="muted">{data.solvedTotal} solved all-time</p>
          </div>
        </section>
        <section>
          <Ring value={plan.total - plan.remaining} max={plan.total} color="var(--lavender)">
            <strong>{Math.round((100 * (plan.total - plan.remaining)) / Math.max(1, plan.total))}<small>%</small></strong>
            <span className="muted">Track {settings.track}</span>
          </Ring>
          <div>
            <p className="label"><CalendarDays size={14} /> {plan.daysLeft ? `${plural(plan.daysLeft, 'day')} left` : 'This week'}</p>
            <p className="serif clamp" title={topics}>{topics ?? 'Track complete 🎓'}</p>
            {week && <p className="muted">{plan.thisWeek.length - week.problems.length} of {plan.thisWeek.length} done this week</p>}
          </div>
        </section>
      </div>

      <Week week={data.week} />

      <Section title="A year of practice" icon={<Mountain size={18} />}>
        <Heatmap days={data.heatmap} />
      </Section>

      <div className="two-three">
        <Section title="Needs a little love" icon={<HeartHandshake size={18} />}>
          {weak.length ? weak.map((t) => <Bar key={t.name} {...t} tone="peach" />) : <p className="muted">Every topic on your track is complete. Time for revision!</p>}
          <div className="thought">
            <p className="eyebrow">Thought of the day · {thought.name}</p>
            {thought.card.core}
          </div>
        </Section>
        <Section title="Platforms" icon={<Link2 size={18} />} aside={<button className="quiet" onClick={() => go('settings')}>Manage</button>}>
          <div className="platforms">
            {data.platforms.map((p) => (
              <div key={p.platform} className="inset">
                <p>
                  <strong>{PLATFORM_LABEL[p.platform]}</strong>
                  <small className={p.error ? 'bad-text' : 'muted'} title={p.error ?? p.warning ?? undefined}>{!p.username ? 'not linked' : p.error ? 'sync issue' : ago(p.lastOk)}</small>
                </p>
                {p.username ? (
                  <div>
                    <span className="figure">{p.solved}<small>solved</small></span>
                    {p.rating != null && <span className="figure">{p.rating}<small>rating{p.maxRating ? ` · max ${p.maxRating}` : ''}</small></span>}
                  </div>
                ) : (
                  <button className="link" onClick={() => go('settings')}>Add username</button>
                )}
              </div>
            ))}
            <div className="inset">
              <p>
                <strong>SkillRack</strong>
                <small className={skillrack?.error ? 'bad-text' : 'muted'} title={skillrack?.error ?? undefined}>{!skillrack ? 'not linked' : skillrack.error ? 'sync issue' : ago(skillrack.lastOk)}</small>
              </p>
              {skillrack ? (
                skillrack.totals && (
                  <>
                    <div>
                      <span className="figure">{skillrack.totals.solved}<small>solved</small></span>
                      {skillrack.totals.bronze != null && <span className="figure">{skillrack.totals.bronze}<small>bronze</small></span>}
                    </div>
                    <small className="muted">Rank {skillrack.totals.rank ?? '–'} · Track {skillrack.totals.codeTrack ?? '–'} · Test {skillrack.totals.codeTest ?? '–'} · Tutor {skillrack.totals.codeTutor ?? '–'}</small>
                  </>
                )
              ) : (
                <button className="link" onClick={() => go('settings')}>Add profile link</button>
              )}
            </div>
          </div>
        </Section>
      </div>
    </>
  )
}
