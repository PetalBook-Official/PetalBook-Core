// The notices at the top of a page (components/layout/Notice). Whoever has something to say puts it here, and one of them
// at a time is shown: the most important.
import { createContext, useLayoutEffect, useState, type ReactNode } from 'react'

// The most important first. What changes what the person may do, or what is theirs, comes before what only informs:
// whose eyes the app is seen with; an emergency entry; what the site calls urgent; a page that was taken away (its
// unsaved text can be copied); then the rest of the news, the connection, what limits a space, and what concerns one
// page. The last three stay for as long as one is there, so they must not hide the others.
export const ORDER = [
  'view-as',
  'emergency',
  'urgent',
  'lost',
  'announcement',
  'offline',
  'admin-view',
  'unsure',
  'read-only',
  'storage',
  'device',
  'settings',
  'source-problem',
  'stale-source',
  'kept',
  'managing',
  'scoped',
  'open-space',
] as const
export type NoticeKind = (typeof ORDER)[number]

export type NoticeTone = 'general' | 'white' | 'warning' | 'urgent' | 'readonly' | 'quiet' | 'back' | 'view'

export interface NoticeAction {
  label: string
  // The button's name, where the label alone does not say enough.
  name?: string
  slot?: string
  onClick?: () => void
  // What the button opens in a popover.
  popup?: ReactNode
  disabled?: boolean
  busy?: boolean
  // It opens a dialog.
  dialog?: boolean
}

// What a notice says. Plain words and callbacks: it is drawn elsewhere, outside what the caller stands in.
export interface NoticeContent {
  kind: NoticeKind
  tone: NoticeTone
  icon: ReactNode
  text: ReactNode
  // Another one fades in, in place of the words.
  on?: string
  lang?: string
  title?: string
  // How a screen reader takes it: told when it comes (status, alert), or a region that can be gone to.
  role?: 'status' | 'alert' | 'region'
  label?: string
  slot: string
  data?: Record<`data-${string}`, string | number | boolean | undefined>
  actions?: NoticeAction[]
  close?: { label: string; slot?: string; disabled?: boolean; onClose: () => void }
}

export interface Shown extends NoticeContent {
  id: string
}

export interface NoticeState {
  top: Shown | null
  // How the last change between nothing and something came: with no motion.
  instant: boolean
}

export function createNotices() {
  const entries = new Map<string, NoticeContent>()
  const listeners = new Set<() => void>()
  let state: NoticeState = { top: null, instant: true }
  const changed = (instant: boolean) => {
    let top: Shown | null = null
    for (const [id, content] of entries)
      if (!top || ORDER.indexOf(content.kind) < ORDER.indexOf(top.kind)) top = { id, ...content }
    state = { top, instant: !top === !state.top ? state.instant : instant }
    listeners.forEach((fn) => fn())
  }
  return {
    // `instant`: it came with the page.
    put(id: string, content: NoticeContent, instant: boolean) {
      const came = !entries.has(id)
      entries.set(id, content)
      changed(came && instant)
    },
    take(id: string, instant: boolean) {
      if (entries.delete(id)) changed(instant)
    },
    get: () => state,
    subscribe: (fn: () => void) => {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
  }
}
export type Notices = ReturnType<typeof createNotices>

// The window's notices. A panel over the page has its own (NoticeArea).
export const appNotices = createNotices()
export const NoticesContext = createContext<Notices>(appNotices)

export function useNotices(notices: Notices): NoticeState {
  const [state, set] = useState(notices.get)
  // (Before the first paint, unlike an external store's subscription: a notice that came with the page is in it.)
  useLayoutEffect(() => {
    const read = () => set(notices.get())
    const off = notices.subscribe(read)
    read()
    return () => void off()
  }, [notices])
  return state
}

// Says where the page's column begins, for the notice at the top of the window to begin there too (edges.css): beside
// the sidebar, which does not move for it.
export function useNoticeColumn(column: HTMLElement | null) {
  useLayoutEffect(() => {
    if (!column || typeof ResizeObserver === 'undefined') return
    const root = document.documentElement
    // (The layout's place: a page that slides is not followed.)
    const say = () => root.style.setProperty('--notice-l', `${column.offsetLeft}px`)
    say()
    const sized = new ResizeObserver(say)
    sized.observe(column)
    return () => {
      sized.disconnect()
      root.style.removeProperty('--notice-l')
    }
  }, [column])
}
