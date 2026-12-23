import { dateKey } from '../../shared/dates'
import type { SkillrackTotals } from '../../shared/types'
import { htmlToText, request } from '../http'
import type { SyncContext, SyncResult } from './index'

/** Checks a pasted profile link and drops everything but the profile's ID and key. */
export function parseLink(text: string): { id: string; url: string } {
  const url = URL.parse(text.trim())
  if (url?.protocol === 'https:' && /^(www\.)?skillrack\.com$/.test(url.hostname)) {
    const short = /^\/profile\/(\d+)\/(\w+)\/?$/.exec(url.pathname)
    if (short) return { id: short[1], url: `https://www.skillrack.com/profile/${short[1]}/${short[2]}` }
    const id = url.searchParams.get('id')
    const key = url.searchParams.get('key')
    if (/^\/faces\/resume\.xhtml/.test(url.pathname) && /^\d+$/.test(id ?? '') && /^\w+$/.test(key ?? '')) {
      return { id: id!, url: `https://www.skillrack.com/faces/resume.xhtml?id=${id}&key=${key}` }
    }
  }
  throw new Error('That isn’t a SkillRack profile link. Open your profile on SkillRack and copy the whole address, including the key.')
}

/** SkillRack has no API and its profile page names no problems, only totals. */
export function parseProfile(html: string): SkillrackTotals {
  const found = new Map(
    [...html.matchAll(/class="value">([\s\S]*?)<\/div>\s*<div class="label">([\s\S]*?)<\/div>/g)].map((m) => [htmlToText(m[2]).toUpperCase(), htmlToText(m[1])])
  )
  const number = (label: string) => (/^\d+$/.test(found.get(label) ?? '') ? Number(found.get(label)) : null)
  const solved = number('PROGRAMS SOLVED')
  if (solved == null) throw new Error('couldn’t read your profile. Check the link in Settings; if it still opens in a browser, SkillRack may have changed the page')
  return { solved, rank: number('RANK'), bronze: number('BRONZE'), codeTrack: number('CODE TRACK'), codeTest: number('CODE TEST'), codeTutor: number('CODE TUTOR') }
}

/** Never throws, like syncPlatform. */
export async function syncSkillrack({ store, skillrackLink }: SyncContext): Promise<SyncResult> {
  const platform = 'skillrack'
  const link = skillrackLink()
  if (!link) return { platform, ok: false, added: 0, message: 'No SkillRack link set' }
  const stale = { platform, ok: false, added: 0, message: 'SkillRack link changed' } as const
  try {
    const totals = parseProfile(await request(link))
    // The link may have changed while we were fetching; never save the old profile's solves.
    if (skillrackLink() !== link) return stale
    const added = store.saveSkillrack(totals, dateKey(), Date.now())
    return { platform, ok: true, added, message: added ? `${added} new` : 'Up to date' }
  } catch (e) {
    if (skillrackLink() !== link) return stale
    const message = (e as Error).message
    store.setSyncState(platform, { error: message })
    return { platform, ok: false, added: 0, message: `SkillRack: ${message}` }
  }
}
