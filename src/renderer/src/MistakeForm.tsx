import { useState } from 'react'
import type { Mistake, MistakeInput, Problem } from '../../shared/types'
import { api } from './api'
import { useShell } from './ui'

const FIELDS = [
  ['mistake', 'What went wrong?'],
  ['why', 'Why did it happen?'],
  ['insight', 'What was the key idea?'],
  ['pattern', 'Which pattern was it?'],
  ['avoid', 'What will you do next time?']
] as const

export function MistakeForm({ problem, edit, done }: { problem?: Problem; edit?: Mistake; done: () => void }) {
  const { act } = useShell()
  const [m, setM] = useState<MistakeInput>(
    edit ?? { problemKey: problem?.key ?? null, title: problem?.title ?? '', mistake: '', why: '', insight: '', pattern: '', avoid: '' }
  )
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault()
        void act(api.saveMistake(edit?.id ?? null, m), 'Mistake saved').then((ok) => ok && done())
      }}
    >
      {!problem && (
        <label>
          Problem
          <input required value={m.title} onChange={(e) => setM({ ...m, title: e.target.value })} />
        </label>
      )}
      {FIELDS.map(([k, label]) => (
        <label key={k}>
          {label}
          <textarea rows={k === 'pattern' ? 1 : 2} required={k === 'mistake'} value={m[k]} onChange={(e) => setM({ ...m, [k]: e.target.value })} />
        </label>
      ))}
      <div className="buttons">
        <button className="primary">Save</button>
        <button type="button" className="quiet" onClick={done}>
          Cancel
        </button>
      </div>
    </form>
  )
}
