import { useState, type InputHTMLAttributes } from 'react'
import { PLATFORMS, PLATFORM_LABEL, type Settings, type Track } from '../../../shared/types'
import { api, useData } from '../api'
import { Loading, Section, useShell } from '../ui'

/** Saves when you leave the field or press Enter, not on every key. */
function Field({ label, value, save, ...props }: { label: string; value: string; save: (v: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value'>) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <label>
      {label}
      <input
        {...props}
        value={draft ?? value}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        onBlur={(e) => {
          if (draft != null && draft !== value && e.target.checkValidity()) save(draft)
          setDraft(null)
        }}
      />
    </label>
  )
}

function SecretField({ label, saved, save, help }: { label: string; saved: boolean; save: (v: string) => void; help: string }) {
  const [draft, setDraft] = useState('')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        save(draft)
        setDraft('')
      }}
    >
      <label>
        {label} {saved && <span className="muted">(saved)</span>}
        <span className="inline">
          <input type="password" autoComplete="off" placeholder={saved ? 'Paste a new one to replace it' : 'Paste it here'} value={draft} onChange={(e) => setDraft(e.target.value)} />
          <button disabled={!draft.trim()}>Save</button>
          {saved && <button type="button" className="quiet" onClick={() => save('')}>Remove</button>}
        </span>
      </label>
      <p className="muted">{help}</p>
    </form>
  )
}

function Status({ p }: { p: { solved: number; lastOk: number | null; error: string | null; warning?: string | null } }) {
  if (p.error) return <p className="notice bad">Sync failed: {p.error}</p>
  return (
    <p className={p.warning ? 'notice' : 'muted'}>
      {p.lastOk ? `${p.solved} solved · synced ${new Date(p.lastOk).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : 'Not synced yet'}
      {p.warning && `. ${p.warning}`}
    </p>
  )
}

export function SettingsPage() {
  const { act, toast } = useShell()
  const { data: s, error, reload } = useData(() => api.getSettings())
  const { data: platforms } = useData(() => api.platforms())
  const { data: skillrack } = useData(() => api.skillrack())
  const { data: info } = useData(() => api.info())
  const [syncing, setSyncing] = useState(false)
  const [confirmRestore, setConfirmRestore] = useState(false)
  if (!s || !platforms || !info) return <Loading error={error} />

  const set = (patch: Partial<Settings>) => void act(api.setSettings(patch).then(reload))
  const secret = (name: 'gemini' | 'leetcode' | 'skillrack') => (v: string) => void act(api.setSecret(name, v), v ? 'Saved, encrypted on this computer' : 'Removed')
  const toggle = (key: 'reminders' | 'contestReminders' | 'launchAtStartup', label: string) => (
    <label className="check">
      <input type="checkbox" checked={s[key]} onChange={(e) => set({ [key]: e.target.checked })} /> {label}
    </label>
  )
  const flip = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  return (
    <div className="settings">
      <Section title="You">
        <Field label="Your name (for the greeting)" value={s.name} maxLength={40} save={(v) => set({ name: v.trim() })} />
        <p className="label">Theme</p>
        <div className="buttons" role="radiogroup" aria-label="Theme">
          {(['system', 'light', 'dark'] as const).map((t) => (
            <button key={t} role="radio" aria-checked={s.theme === t} onClick={() => set({ theme: t })}>
              {{ system: 'Same as Windows', light: 'Light', dark: 'Dark' }[t]}
            </button>
          ))}
        </div>
      </Section>

      <Section
        title="Accounts"
        aside={
          <button
            disabled={syncing}
            onClick={async () => {
              setSyncing(true)
              await act(api.sync())
              setSyncing(false)
            }}
          >
            {syncing ? 'Syncing…' : 'Sync now'}
          </button>
        }
      >
        {platforms.map((p) => (
          <div key={p.platform}>
            <Field label={`${PLATFORM_LABEL[p.platform]} username`} value={p.username} save={(v) => set({ usernames: { ...s.usernames, [p.platform]: v.trim() } })} />
            {p.username.trim() && <Status p={p} />}
          </div>
        ))}
        <p className="muted">Changing a username clears what was synced from the old one. Problems you marked yourself stay.</p>
        <SecretField
          label="LeetCode cookie"
          saved={s.hasLeetcodeCookie}
          save={secret('leetcode')}
          help="Optional. It lets the app see solves older than your latest 20. On leetcode.com, press F12, open Application, then Cookies, and copy the value of LEETCODE_SESSION. Treat it like a password; it is stored encrypted."
        />
        <div>
          <SecretField
            label="SkillRack profile link"
            saved={!!skillrack}
            save={secret('skillrack')}
            help="On skillrack.com, open your Profile and copy the whole address. SkillRack only shares totals, so new solves are counted on the day the app sees them, starting from today. Stored encrypted. Removing the link clears its history here."
          />
          {skillrack && <Status p={{ ...skillrack, solved: skillrack.totals?.solved ?? 0 }} />}
        </div>
      </Section>

      <Section title="Daily plan">
        <Field label="Problems a day" type="number" min={1} max={20} required value={String(s.dailyGoal)} save={(v) => set({ dailyGoal: Number(v) })} />
        <label>
          Focus
          <select value={s.focus} onChange={(e) => set({ focus: e.target.value as Settings['focus'] })}>
            <option value="both">Interviews and contests</option>
            <option value="interview">Interviews only</option>
            <option value="competitive">Contests only</option>
          </select>
        </label>
        <label>
          Problem sheet
          <select value={s.track} onChange={(e) => set({ track: e.target.value as Track })}>
            <option value="A">Short: the most important problems</option>
            <option value="B">Standard</option>
            <option value="C">Everything</option>
          </select>
        </label>
        <Field label="Target date (optional)" type="date" value={s.targetDate ?? ''} save={(v) => set({ targetDate: v || null })} />
        <details>
          <summary>Target companies ({s.targetCompanies.length})</summary>
          <div className="checks">
            {info.companies.map((c) => (
              <label key={c} className="check">
                <input type="checkbox" checked={s.targetCompanies.includes(c)} onChange={() => set({ targetCompanies: flip(s.targetCompanies, c) })} /> {c}
              </label>
            ))}
          </div>
        </details>
      </Section>

      <Section title="Reminders">
        {toggle('reminders', 'Remind me about my daily goal and streak')}
        <Field label="Goal reminder time" type="time" required value={s.reminderTime} save={(v) => set({ reminderTime: v })} />
        {toggle('contestReminders', 'Remind me before contests')}
        <Field label="Minutes before a contest" type="number" min={5} max={240} required value={String(s.contestLeadMin)} save={(v) => set({ contestLeadMin: Number(v) })} />
        <div className="checks">
          {PLATFORMS.map((p) => (
            <label key={p} className="check">
              <input type="checkbox" checked={s.contestPlatforms.includes(p)} onChange={() => set({ contestPlatforms: flip(s.contestPlatforms, p) })} /> {PLATFORM_LABEL[p]}
            </label>
          ))}
        </div>
        {toggle('launchAtStartup', 'Start with Windows, in the tray')}
      </Section>

      <Section title="AI tutor">
        <SecretField label="Gemini key" saved={s.hasGeminiKey} save={secret('gemini')} help="Get one from Google AI Studio. Your questions, code, logged mistakes and the problem are sent to Google when you use the tutor." />
        <Field label="Model" value={s.aiModel} required save={(v) => set({ aiModel: v.trim() })} />
      </Section>

      <Section title="Your data">
        <div className="buttons">
          <button onClick={() => void act(api.exportBackup().then((f) => f && toast(`Saved to ${f}`)))}>Save a backup…</button>
          {confirmRestore ? (
            <>
              <button
                onClick={() => {
                  setConfirmRestore(false)
                  void act(api.restoreBackup().then((f) => f && toast(`Restored. What it replaced is in ${f}`)))
                }}
              >
                Replace my current data…
              </button>
              <button className="quiet" onClick={() => setConfirmRestore(false)}>Cancel</button>
            </>
          ) : (
            <button onClick={() => setConfirmRestore(true)}>Restore a backup</button>
          )}
          <button className="quiet" onClick={() => void act(api.openBackups())}>Open backup folder</button>
          <button className="quiet" onClick={() => void act(api.importOld(), 'Your old data is here')}>Import from the first DSA Desk</button>
        </div>
        <p className="muted">A backup is made every day and the last ten are kept. Keys and cookies are never included. Restoring saves your current data to the backup folder first.</p>
      </Section>

      <p className="muted">
        Version {info.version}. {info.update === 'unavailable' ? 'Automatic updates aren’t set up yet.' : info.update === 'ready' ? 'An update is ready to install.' : 'Updates install automatically.'}
      </p>
    </div>
  )
}
