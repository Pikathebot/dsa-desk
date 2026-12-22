import type { Guide, GuideDetails, GuideProblem, Track } from '../../shared/types'

/** Cross-listed problems ("see #55") keep their details on the original entry. */
export function detailsOf(guide: Guide, p: GuideProblem): GuideDetails {
  return (p.details.seeAlso && guide.problems.find((x) => x.no === p.details.seeAlso)?.details) || p.details
}

export function askedAt(d: GuideDetails, company: string): boolean {
  return !!d.everywhere || !!d.companies?.includes(company)
}

/** A track's problems in study order, one entry per slug. */
export function trackProblems(guide: Guide, track: Track): GuideProblem[] {
  const wanted = new Set(guide.tracks[track])
  const list = guide.problems.filter((p) => wanted.has(p.no))
  if (track === 'A') {
    const order = new Map(guide.trackATopicOrder.map((t, i) => [t, i]))
    list.sort((a, b) => (order.get(a.topic) ?? 99) - (order.get(b.topic) ?? 99) || a.no - b.no)
  }
  return [...new Map(list.map((p) => [p.slug, p]).reverse() as [string, GuideProblem][]).values()].reverse()
}
