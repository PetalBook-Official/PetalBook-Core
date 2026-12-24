// The shapes of the site's announcements (docs/api.md, "Announcements"), apart from the calls so that the fixtures
// can read them.

export type AnnouncementKind = 'general' | 'warning' | 'urgent'
export type AnnouncementColor = 'blue' | 'white' | 'amber' | 'red'
export type AnnouncementState = 'draft' | 'live' | 'withdrawn'

// Where a device is, as a condition names it.
export type AnnouncementPlatform = 'ios' | 'android' | 'windows' | 'macos' | 'linux' | 'web'
// The versions from `from` on and older than `below` ("": not set; the web has none).
export interface PlatformCondition {
  platform: AnnouncementPlatform
  from: string
  below: string
}
// Who of the audience sees it: the entries of a list join with OR, the kinds with AND, and an empty kind asks nothing.
export interface AnnouncementConditions {
  platforms: PlatformCondition[]
  role: '' | 'org_admin'
  langs: string[]
}

export interface AnnouncementBar {
  id: string
  level: AnnouncementKind
  color: AnnouncementColor
  title: string
  lang: string
  until: string
  // A draft its writer shows to themselves; nobody else sees it.
  test?: true
}

export interface AnnouncementRead {
  id: string
  level: AnnouncementKind
  color: AnnouncementColor
  title: string
  // A small part of HTML (publish.Notice); components/announcements/NoticeText builds only what it knows of it.
  html: string
  lang: string
  at: string
  test?: true
}

export interface AnnouncementText {
  title: string
  body: string
}

// What a draft is made of, and what PUT and preview take.
export interface AnnouncementInput {
  kind: AnnouncementKind
  color: AnnouncementColor
  audience: 'all'
  bar: boolean
  barDays: number
  mail: boolean
  lang: string
  texts: Record<string, AnnouncementText>
  // Left out of a PUT, the draft's stay as they are.
  conditions?: AnnouncementConditions
}

export interface AdminAnnouncement {
  id: string
  state: AnnouncementState
  kind: AnnouncementKind
  color: AnnouncementColor
  audience: string
  tenants: { id: string; name: string }[]
  people: { id: string; name: string }[]
  bar: boolean
  barDays: number
  barUntil: string | null
  mail: boolean
  lang: string
  texts: Record<string, AnnouncementText>
  starts: string | null
  ends: string | null
  zone: string
  rev: number
  // null: the server cannot read them, and nobody meets them.
  conditions: AnnouncementConditions | null
  // Who met them when it was sent, an estimate; null for a draft. `reads` can pass it.
  reach: { people: number; devices: number } | null
  // When it stops being shown; null for a draft and a withdrawn one.
  showsUntil: string | null
  published: string | null
  withdrawn: string | null
  sentBy: { id: string; name: string } | null
  reads: number
  created: string
  updated: string
}

export type AnnouncementItem = Omit<AdminAnnouncement, 'texts' | 'tenants' | 'people'> & { title: string }

export interface AnnouncementList {
  items: AnnouncementItem[]
  next: string
  // How many there are with the same search, whatever state and page were asked for.
  counts: { showing: number; draft: number; ended: number }
}

export interface AnnouncementProblem {
  lang: string
  code: string
  text: string
}

export interface AnnouncementPreview {
  color: AnnouncementColor
  languages: Record<string, { title: string; html: string }>
  problems: AnnouncementProblem[]
  hosts: string[]
}

// The devices in use within the last `days`, by platform; every platform is there, `versions` newest first.
export interface AnnouncementDevices {
  days: number
  platforms: {
    platform: AnnouncementPlatform
    devices: number
    // Of no known version: no condition on a version meets them.
    unknown: number
    // `older`: how many "below this version" meets.
    versions: { version: string; devices: number; older: number }[]
  }[]
}

// Who meets the conditions now; `everyone` is the people without any.
export interface AnnouncementAudience {
  people: number
  devices: number
  everyone: number
  estimate: boolean
}

export interface AnnouncementPlan {
  people: number
  devices: number
  estimate: boolean
  // The number of people is typed to confirm.
  typeCount: boolean
  mails: number
  noAddress: number
  newsOff: number
  disabled: number
  languages: { lang: string; people: number; gets: string }[]
  hosts: string[]
  minutes: number
}

export interface AnnouncementConfirm {
  confirm: string
  expires: string
  count: number
  plan: AnnouncementPlan[]
}

// What `state` may be: `showing` and `ended` are the sent ones by what people still see (docs/api.md, "Announcements").
export type AnnouncementListState = 'showing' | 'draft' | 'ended' | 'live' | 'withdrawn'
export interface AnnouncementListParams {
  state?: AnnouncementListState | (string & {})
  q?: string
  cursor?: string
  limit?: number
}
