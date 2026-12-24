import katex from 'katex'
import 'katex/dist/katex.min.css'
import { useEffect, useRef, useState } from 'react'
import { splitMath } from '../../shared/math'
import type { ChatMessage } from '../../shared/types'
import { api, type Result } from './api'
import { useShell } from './ui'

type Preset = NonNullable<Parameters<typeof api.ask>[1]>
const PRESETS: [Preset, string][] = [
  ['explain', 'Explain'],
  ['hint', 'Hint'],
  ['approach', 'Approach'],
  ['review', 'Review my code']
]

// KaTeX escapes its input and, with trust off by default, can't produce links or load anything.
function Maths({ text }: { text: string }) {
  return splitMath(text).map((p, i) =>
    p.display === undefined ? p.text : <span key={i} dangerouslySetInnerHTML={{ __html: katex.renderToString(p.text, { displayMode: p.display, throwOnError: false, strict: 'ignore' }) }} />
  )
}

/** Plain text with code blocks set apart. */
function Text({ text, math }: { text: string; math?: boolean }) {
  return text.split(/```\w*\n?/).map((part, i) => (i % 2 ? <pre key={i}>{part}</pre> : <span key={i}>{math ? <Maths text={part} /> : part}</span>))
}

export function Chat({ id, code }: { id: string; code?: string }) {
  const { act, go } = useShell()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [partial, setPartial] = useState('')
  const [settings, setSettings] = useState<Result<'getSettings'> | null>(null)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void api.chat(id).then(setMessages)
    void api.getSettings().then(setSettings)
  }, [id])
  useEffect(() => window.desk.on('ai-text', (key: string, text: string) => key === id && setPartial(text)), [id])
  useEffect(() => {
    // Braces matter: scrollIntoView returns a promise, which React would take for a cleanup function.
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [messages, busy, partial])

  const ask = async (preset: Preset | null, text: string) => {
    setBusy(true)
    setPartial('')
    const ok = await act(
      api.ask(id, preset, text).then((next) => {
        setMessages(next)
        setPartial('')
      })
    )
    if (ok && !preset) setDraft('')
    setBusy(false)
  }
  if (settings && !settings.hasGeminiKey) {
    return (
      <p className="muted">
        The tutor needs a Gemini key. <button onClick={() => go('settings')}>Add it in Settings</button>
      </p>
    )
  }
  return (
    <div className="chat">
      <div className="buttons">
        {id === 'mistakes' ? (
          <button disabled={busy} onClick={() => void ask('patterns', '')}>
            Find patterns in my mistakes
          </button>
        ) : (
          PRESETS.map(([p, label]) => (
            <button key={p} disabled={busy || (p === 'review' && !code?.trim())} title={p === 'review' && !code?.trim() ? 'Paste your code under Notes and solution first' : undefined} onClick={() => void ask(p, p === 'review' ? `\`\`\`\n${code}\n\`\`\`` : '')}>
              {label}
            </button>
          ))
        )}
        {messages.length > 0 && (
          <button className="quiet" disabled={busy} onClick={() => void act(api.clearChat(id).then(() => setMessages([])))}>
            Clear chat
          </button>
        )}
      </div>
      {messages.map((m, i) => (
        <div key={i} className={`msg ${m.role}`}>
          <Text text={m.text} math={m.role === 'model'} />
        </div>
      ))}
      {busy &&
        (partial ? (
          <div className="msg model">
            <Text text={partial} math />
          </div>
        ) : (
          <p className="muted">Thinking…</p>
        ))}
      <div ref={end} />
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (draft.trim() && !busy) void ask(null, draft)
        }}
      >
        <textarea
          aria-label="Ask the tutor"
          placeholder="Ask a question, or paste the statement or your code"
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              e.currentTarget.form!.requestSubmit()
            }
          }}
        />
        <button className="primary" disabled={busy || !draft.trim()}>
          Ask
        </button>
      </form>
    </div>
  )
}
