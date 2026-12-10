// An organisation's own address (docs/api.md, "An organisation's own address"). Sessions are per host. From the app's
// host, going to an organisation that is served at its own host carries the session over by a ticket
// (POST /api/session/handoff). A session on an organisation's host is that organisation's alone: leaving it means going
// to the other place's origin, which has its own session or its sign-in page.

import type { SessionHost } from '@/api/types'
import { useSession } from '@/api/hooks'

// The browser's location, behind one object so that a test can stand in for it (jsdom cannot navigate).
export const hostNav = {
  // The host name[:port] the page is served on.
  here: (): string => window.location.host,
  protocol: (): string => window.location.protocol,
  href: (): string => window.location.href,
  assign: (url: string): void => window.location.assign(url),
  replace: (url: string): void => window.location.replace(url),
}

// How the browser gets to a place that is served at another host.
export type Move = { kind: 'handoff'; host: string } | { kind: 'go'; url: string }

// The origin of a host name[:port], in the page's scheme, with a path.
export const originOf = (host: string, path = '/'): string => `${hostNav.protocol()}//${host}${path}`

// The way to `place`, or null when the page can switch itself:
//  - on the app's host: an organisation with a host of its own is reached by a handoff;
//  - on an organisation's host: any other place is reached by going to its origin (the app's for the home and for an
//    organisation without a host, the organisation's own host otherwise);
//  - anything else (nobody uses hosts, or the place is served here): null.
export function moveTo(
  place: { home: boolean; host?: string | undefined },
  sessionHost: Pick<SessionHost, 'app'> | undefined,
  here: string = hostNav.here(),
): Move | null {
  if (sessionHost) {
    if (!place.home && place.host) return place.host === here ? null : { kind: 'go', url: originOf(place.host) }
    return sessionHost.app === here ? null : { kind: 'go', url: originOf(sessionHost.app) }
  }
  if (!place.home && place.host && place.host !== here) return { kind: 'handoff', host: place.host }
  return null
}

// The organisation whose host the page is served on, if it is one.
export function useTenantHost(): SessionHost | undefined {
  return useSession().data?.host
}

// Where a passkey is used from an organisation's host: all WebAuthn ceremonies are the app host's. Its sign-in page, for
// the organisation, brings the person back to this very address.
export function appPasskeyUrl(host: SessionHost): string {
  const back = encodeURIComponent(hostNav.href())
  return originOf(host.app, `/login?tenant=${encodeURIComponent(host.slug)}&return=${back}`)
}
export const goToAppForPasskey = (host: SessionHost): void => hostNav.assign(appPasskeyUrl(host))

// An absolute `return` of the app's sign-in page: when its host is one of the person's organisations' hosts, the host
// and the path inside it. Anything else (another site, a host that is not theirs) is null: it is never followed.
export function hostReturn(
  raw: string | null | undefined,
  tenants: readonly { host?: string | undefined }[] | undefined,
): { host: string; next: string } | null {
  if (!raw || !/^https?:\/\//i.test(raw)) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (!(tenants ?? []).some((t) => t.host !== undefined && t.host === url.host)) return null
  return { host: url.host, next: url.pathname + url.search }
}
