export const PLATFORMS = ['leetcode', 'codeforces', 'atcoder', 'gfg'] as const
export type Platform = (typeof PLATFORMS)[number]
export const PLATFORM_LABEL: Record<Platform, string> = {
  leetcode: 'LeetCode',
  codeforces: 'Codeforces',
  atcoder: 'AtCoder',
  gfg: 'GeeksforGeeks'
}
export const PREFIX: Record<Platform, string> = { leetcode: 'lc:', codeforces: 'cf:', atcoder: 'ac:', gfg: 'gfg:' }

/** 1 = forgot, 2 = hard, 3 = good, 4 = easy (the FSRS grades). */
export type Grade = 1 | 2 | 3 | 4
export type Track = 'A' | 'B' | 'C'

export interface Problem {
  key: string
  platform: Platform
  title: string
  url: string
  difficulty: string | null
  rating: number | null
  topic: string | null
  guideNo: number | null
}

export interface GuideDetails {
  pattern?: string
  concept?: string
  why?: string
  prereqs?: string
  approach?: string
  insight?: string
  mistake?: string
  variation?: string
  companies?: string[]
  companyNote?: string
  everywhere?: boolean
  seeAlso?: number
}
export interface GuideProblem {
  no: number
  title: string
  difficulty: string
  level: number
  priority: number
  topic: string
  slug: string
  url: string
  details: GuideDetails
}
export interface Guide {
  topics: { name: string; card: { signals: string; core: string; complexity: string; traps: string } }[]
  problems: GuideProblem[]
  tracks: Record<Track, number[]>
  trackATopicOrder: string[]
  lists: { essential: number[]; core: number[]; highestRoi: number[] }
  simulations: { id: number; name: string; problems: number[] }[]
}

export interface Settings {
  onboarded: boolean
  /** Used in the dashboard greeting. */
  name: string
  usernames: Record<Platform, string>
  track: Track
  focus: 'interview' | 'both' | 'competitive'
  dailyGoal: number
  targetDate: string | null
  targetCompanies: string[]
  reminders: boolean
  reminderTime: string
  contestReminders: boolean
  contestLeadMin: number
  contestPlatforms: Platform[]
  launchAtStartup: boolean
  theme: 'system' | 'light' | 'dark'
  aiModel: string
}

export type EventKind = 'solve' | 'review'
export type EventSource = 'manual' | 'sync' | 'import'
export interface Activity {
  key: string
  at: number
  kind: EventKind
  source: EventSource
  /** False when the platform doesn't say when it was solved. */
  dated: boolean
  grade: Grade | null
  minutes: number | null
}

/** SkillRack isn't a Platform: it only gives totals, so it has no problems, picks or contests. */
export interface SkillrackTotals {
  solved: number
  rank: number | null
  bronze: number | null
  codeTrack: number | null
  codeTest: number | null
  codeTutor: number | null
}

export interface SyncState {
  platform: Platform | 'skillrack'
  lastOk: number | null
  cursor: number | null
  rating: number | null
  maxRating: number | null
  remoteTotal: number | null
  /** The last sync failed. */
  error: string | null
  /** The last sync worked, but something needs attention. */
  warning: string | null
}

export interface Mistake {
  id: number
  problemKey: string | null
  title: string
  mistake: string
  why: string
  insight: string
  pattern: string
  avoid: string
  createdAt: number
}
export type MistakeInput = Omit<Mistake, 'id' | 'createdAt'>

export interface Note {
  note: string
  solution: string
  language: string
}

export interface Contest {
  id: string
  platform: Platform
  name: string
  url: string
  start: number
  durationMin: number
}

export interface DailyPick {
  id: number
  problem: Problem
  kind: 'interview' | 'rated'
  reasons: string[]
  done: boolean
}

export interface Timer {
  key: string
  title: string
  /** Null while paused. */
  startedAt: number | null
  elapsedMs: number
}

export interface Mock {
  id: number
  name: string
  startedAt: number
  durationMin: number
  finishedAt: number | null
  problems: (Problem & { solved: boolean })[]
}

export interface ChatMessage {
  role: 'user' | 'model'
  text: string
}
