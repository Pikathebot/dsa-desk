import { PLATFORM_LABEL, type Contest } from './types'

/** 20261024T120000Z */
const utc = (t: number) => new Date(t).toISOString().replace(/[-:]|\.\d{3}/g, '')

export function googleCalendarUrl(c: Contest): string {
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: 'TEMPLATE',
    text: c.name,
    dates: `${utc(c.start)}/${utc(c.start + c.durationMin * 60_000)}`,
    details: `${PLATFORM_LABEL[c.platform]} contest\n${c.url}`,
    location: c.url
  })}`
}
