import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { vi } from 'vitest'
import guide from '../src/main/data/guide.json'
import { Store } from '../src/main/db'
import { Service } from '../src/main/service'
import type { Guide, Problem } from '../src/shared/types'

export const theGuide = guide as unknown as Guide
export const tempDir = () => mkdtempSync(join(tmpdir(), 'dsa-desk-test-'))
export const newStore = (file = ':memory:') => new Store(file)
const crypt = { encrypt: (s: string) => `enc:${Buffer.from(s).toString('hex')}`, decrypt: (s: string) => Buffer.from(s.slice(4), 'hex').toString() }
export const newService = (store = newStore()) => new Service(store, theGuide, crypt, () => {})

export const problem = (key: string, patch: Partial<Problem> = {}): Problem => ({
  key, platform: key.startsWith('cf:') ? 'codeforces' : key.startsWith('ac:') ? 'atcoder' : key.startsWith('gfg:') ? 'gfg' : 'leetcode',
  title: key, url: `https://example.com/${key}`, difficulty: null, rating: null, topic: null, guideNo: null, ...patch
})

export const solve = (store: Store, key: string, at = Date.now(), dated = true) => {
  store.upsertProblem(problem(key))
  store.addEvent({ key, at, kind: 'solve', source: dated ? 'sync' : 'import', dated, grade: null, minutes: null })
}

export const names = (patch: Partial<Record<'leetcode' | 'codeforces' | 'atcoder' | 'gfg', string>>) => ({
  usernames: { leetcode: '', codeforces: '', atcoder: '', gfg: '', ...patch }
})

/** Runs a promise to completion while skipping through request gaps and retry delays. */
export async function fastForward<T>(p: Promise<T>): Promise<T> {
  let done = false
  const settled = p.finally(() => (done = true))
  settled.catch(() => {})
  while (!done) {
    await vi.advanceTimersByTimeAsync(500)
    await new Promise((r) => setImmediate(r))
  }
  return settled
}

type Reply = { status?: number; body: unknown }
/** Replaces the network with canned replies. */
export function stubFetch(reply: (url: string, body: any) => Reply) {
  const calls: { url: string; body: any; at: number }[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = init.body ? JSON.parse(String(init.body)) : null
    calls.push({ url, body, at: Date.now() })
    const r = reply(url, body)
    return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status ?? 200 })
  })
  return calls
}
