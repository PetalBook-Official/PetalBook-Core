// An organisation's own address (docs/api.md, "An organisation's own address"). Sessions are per host, so going to
// an organisation that is served at another host, or from an organisation's host to a place that is not served there,
// is not a change of context inside the page but a move to another host, with the session carried over by a ticket
// (POST /api/session/handoff).

import type { SessionHost } from '@/api/types'

// The browser's location, behind one object so that a test can stand in for it (jsdom cannot navigate).
export const hostNav = {
  // The host name[:port] the page is served on.
  here: (): string => window.location.host,
  assign: (url: string): void => window.location.assign(url),
  replace: (url: string): void => window.location.replace(url),
}

// The host the session must go to for the person to be in `place`, or null when the page can switch itself:
//  - the place has a host of its own and the page is not on it: that host;
//  - the page is on an organisation's host and the place is the personal home or an organisation without a host:
//    the app's host (`session.host.app`);
//  - anything else (nobody uses hosts, or the place is served here): null.
export function handoffHost(
  place: { home: boolean; host?: string | undefined },
  sessionHost: Pick<SessionHost, 'app'> | undefined,
  here: string = hostNav.here(),
): string | null {
  if (!place.home && place.host) return place.host === here ? null : place.host
  if (sessionHost && sessionHost.app !== here) return sessionHost.app
  return null
}
