// The shapes of the site's announcements (docs/api.md, "Announcements"), apart from the calls so that the fixtures
// can read them.

export type AnnouncementKind = 'general' | 'warning' | 'urgent'
export type AnnouncementColor = 'blue' | 'white' | 'amber' | 'red'
export type AnnouncementState = 'draft' | 'live' | 'withdrawn'

export interface AnnouncementBar {
  id: string
  level: AnnouncementKind
  color: AnnouncementColor
  title: string
  lang: string
  until: string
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
  published: string | null
  withdrawn: string | null
  sentBy: { id: string; name: string } | null
  reads: number
  created: string
  updated: string
}

export type AnnouncementItem = Omit<AdminAnnouncement, 'texts' | 'tenants' | 'people' | 'reads'> & { title: string }

export interface AnnouncementList {
  items: AnnouncementItem[]
  next: string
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

export interface AnnouncementPlan {
  people: number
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

export interface AnnouncementListParams {
  state?: string
  q?: string
  cursor?: string
  limit?: number
}
