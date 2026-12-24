import { useCallback, useEffect, useRef, useState } from 'react'
import type { Api } from '../../main/ipc'

declare global {
  interface Window {
    desk: {
      call(name: string, args: unknown[]): Promise<unknown>
      on(channel: 'data-changed' | 'navigate' | 'update' | 'ai-text', cb: (...args: any[]) => void): () => void
    }
  }
}

/** Electron wraps errors as "Error invoking remote method 'api': Error: message". */
const clean = (e: unknown) => (e as Error).message.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '')

export const api = new Proxy({} as Api, {
  get: (_t, name: string) => (...args: unknown[]) =>
    window.desk.call(name, args).catch((e) => {
      throw new Error(clean(e))
    })
})
export type Result<K extends keyof Api> = Awaited<ReturnType<Api[K]>>

/** Loads data and reloads it when anything changes. The old data stays on screen meanwhile, so nothing flickers. */
export function useData<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const latest = useRef(0)
  const fn = useRef(load)
  fn.current = load
  const reload = useCallback(async () => {
    const id = ++latest.current
    try {
      const d = await fn.current()
      if (id !== latest.current) return
      setData(d)
      setError(null)
    } catch (e) {
      if (id === latest.current) setError((e as Error).message)
    }
  }, [])
  useEffect(() => {
    void reload()
    const off = window.desk.on('data-changed', () => void reload())
    return () => {
      off()
      latest.current++
    }
  }, deps)
  return { data, error, reload }
}
