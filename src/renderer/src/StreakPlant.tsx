/** The streak as a potted plant: it gains leaves as it grows, flowers after two weeks, and greys until today is done. */
export function StreakPlant({ streak, active }: { streak: number; active: boolean }) {
  const leaves = Math.min(6, 2 * Math.ceil(streak / 4))
  const height = streak ? 24 + Math.min(30, streak * 3) : 0
  const top = 78 - height
  const color = active ? 'var(--sage)' : 'var(--muted)'
  return (
    <svg className="plant" viewBox="0 0 100 100" role="img" aria-label={`${streak}-day streak`}>
      {streak > 0 ? <path d={`M50 78 C 48 ${78 - height / 2}, 52 ${78 - height / 2}, 50 ${top}`} stroke={color} strokeWidth={2.5} fill="none" strokeLinecap="round" /> : <circle cx={50} cy={72} r={2.2} fill="var(--muted)" />}
      {Array.from({ length: leaves }, (_, i) => {
        const x = i % 2 ? 57 : 43
        const y = 68 - (Math.floor(i / 2) * (height - 14)) / (leaves / 2)
        return <ellipse key={i} cx={x} cy={y} rx={7} ry={3.6} fill={color} transform={`rotate(${i % 2 ? 30 : -30} ${x} ${y})`} />
      })}
      {streak >= 14 && (
        <>
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse key={a} cx={50} cy={top - 5} rx={3.4} ry={5.5} fill="var(--peach)" transform={`rotate(${a} 50 ${top})`} />
          ))}
          <circle cx={50} cy={top} r={3} fill="var(--butter)" />
        </>
      )}
      <path d="M33 78 h34 l-4 16 h-26 z" fill="var(--peach)" />
      <rect x={31} y={74} width={38} height={6} rx={2} fill="var(--peach-deep)" />
    </svg>
  )
}
