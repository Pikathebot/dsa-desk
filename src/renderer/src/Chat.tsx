import { useEffect, useRef, useState } from 'react'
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

/** Plain text with code blocks set apart. */
function Text({ text }: { text: string }) {
  return text.split(/```\w*\n?/).map((part, i) => (i % 2 ? <pre key={i}>{part}</pre> : <span key={i}>{part}</span>))
}

export function Chat({ id, code }: { id: string; code?: string }) {
  const { act, go } = useShell()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [settings, setSettings] = useState<Result<'getSettings'> | null>(null)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void api.chat(id).then(setMessages)
    void api.getSettings().then(setSettings)
  }, [id])
  useEffect(() => {
    // Braces matter: scrollIntoView returns a promise, which React would take for a cleanup function.
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [messages, busy])

  const ask = async (preset: Preset | null, text: string) => {
    setBusy(true)
    const ok = await act(api.ask(id, preset, text).then(setMessages))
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
          <Text text={m.text} />
        </div>
      ))}
      {busy && <p className="muted">Thinking…</p>}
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
