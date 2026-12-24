export class HttpError extends Error {
  constructor(message: string, readonly status: number, readonly body = '') {
    super(message)
  }
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) DSA-Desk/2.0'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Minimum gap between requests to one host. Codeforces allows about one per 2 s; kenkoooo asks for 1 s. */
const GAP_MS: Record<string, number> = { 'codeforces.com': 2100, 'kenkoooo.com': 1100 }
const queues = new Map<string, Promise<unknown>>()

/** Runs requests to a host one at a time, so parallel callers can't slip past the gap together. */
function enqueue<T>(host: string, job: () => Promise<T>): Promise<T> {
  const gap = GAP_MS[host] ?? 300
  const result = (queues.get(host) ?? Promise.resolve()).then(job)
  queues.set(host, result.catch(() => {}).then(() => sleep(gap)))
  return result
}

export interface RequestOptions extends RequestInit {
  timeoutMs?: number
  /** Extra attempts after a network failure, 429 or 5xx. */
  retries?: number
  retryDelayMs?: number
  /** Gets a successful reply piece by piece as it arrives. Use with retries: 0, or pieces repeat. */
  onData?: (text: string) => void
}

export async function request(url: string, opts: RequestOptions = {}): Promise<string> {
  const { timeoutMs = 30_000, retries = 2, retryDelayMs = 2000, onData, ...init } = opts
  const host = new URL(url).host
  for (let attempt = 0; ; attempt++) {
    try {
      return await enqueue(host, async () => {
        const res = await fetch(url, {
          ...init,
          headers: { 'User-Agent': UA, ...(init.headers as Record<string, string>) },
          signal: AbortSignal.timeout(timeoutMs)
        })
        let body = ''
        if (res.ok && onData) {
          const decoder = new TextDecoder()
          for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
            const piece = decoder.decode(chunk, { stream: true })
            body += piece
            onData(piece)
          }
        } else body = await res.text()
        if (!res.ok) throw new HttpError(`${host} responded ${res.status}`, res.status, body)
        return body
      })
    } catch (e) {
      const retryable = !(e instanceof HttpError) || e.status === 429 || e.status >= 500
      if (!retryable || attempt >= retries) {
        throw e instanceof HttpError ? e : new Error(`Couldn’t reach ${host}`, { cause: e })
      }
      await sleep(retryDelayMs * 3 ** attempt)
    }
  }
}

export async function getJson<T = any>(url: string, opts: RequestOptions = {}): Promise<T> {
  const text = await request(url, { ...opts, headers: { Accept: 'application/json', ...(opts.headers as Record<string, string>) } })
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`${new URL(url).host} sent an unexpected reply`)
  }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', le: '≤', ge: '≥', ne: '≠', times: '×' }
export function decodeEntities(s: string): string {
  return s.replace(/&(?:#(\d+)|([a-z]+));/gi, (all, code, name) => (code ? String.fromCodePoint(Number(code)) : (ENTITIES[name] ?? all)))
}
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<sup>(.*?)<\/sup>/g, '^$1')
      .replace(/<li>/gi, '- ')
      .replace(/<br\s*\/?>|<\/(?:p|li|pre|div|h\d)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
