// Where the app's data is, for the words that name the place: a server, or this person's own computer (the engine of
// the desktop app, which says `local` in its session). Noted once from the session, before any screen is drawn.

import type { SessionInfo } from '@/api/types'

let here = false

export function notePlace(session: Pick<SessionInfo, 'mode' | 'local'>): void {
  here = session.mode === 'single' && session.local !== undefined
}

export const inPlace = <T>(server: T, local: T): T => (here ? local : server)
