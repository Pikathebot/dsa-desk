import { useState } from 'react'
import { api, useData } from './api'
import { useShell } from './ui'

/** Shown until the user has imported their old data or chosen to start fresh. */
export function Welcome() {
  const { act, go } = useShell()
  const { data: settings } = useData(() => api.getSettings())
  const [busy, setBusy] = useState(false)
  if (!settings || settings.onboarded) return null
  const finish = () => act(api.setSettings({ onboarded: true }))
  return (
    <section>
      <h2>Welcome to your new desk</h2>
      <p>Bring your solves, revisions and mistakes over from the first DSA Desk, or start by adding your usernames.</p>
      <div className="buttons">
        <button
          className="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            if (await act(api.importOld(), 'Your old data is here. Syncing now…')) await finish()
            setBusy(false)
          }}
        >
          Import my old data
        </button>
        <button
          onClick={async () => {
            await finish()
            go('settings')
          }}
        >
          Start fresh
        </button>
      </div>
    </section>
  )
}
