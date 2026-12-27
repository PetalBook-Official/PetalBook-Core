// The organization in the browser's address (docs/api.md, "The current organization"): `/o/{slug}/…` for an
// organization's pages, `/` and the other plain paths for the personal home, and `/s/{space}` for a space, which
// decides its own organization.
//
// The app's routes know none of it: the router's location is the path without `/o/{slug}`, whatever the address says,
// so every link, `navigate()` and test of a page stays as it is. The address is made at the edge, by the history the
// router is created on (createOrgRouter): it takes `/o/{slug}` off what it reads (a reload, back and forward, a link
// opened in a new tab) and puts it on what the router writes, for the organization the tab is in. Who decides which
// organization that is, is TenantProvider: it reads the address of the location it renders (addressSlug) and tells the
// history what to write (writeAddressOrg). The browser's address runs ahead of what is rendered (the router applies a
// location in a transition, and a blocked back or forward shows its target for a moment), so the history notes the
// organization of each entry it writes or reads.

import { codeGate, type CodeAt } from './codeGate'
import { addressRewritten, throughLayers } from './layers'
import { isPrivate } from './privateEntry'
import { shellIdentity } from './shell'
import {
  UNSAFE_createBrowserHistory as createBrowserHistory,
  UNSAFE_createRouter as createRouter,
  UNSAFE_defaultMapRouteProperties as defaultMapRouteProperties,
  parsePath,
  type Location,
  type Path,
  type RouteObject,
  type To,
} from 'react-router'

const PREFIX = /^\/o\/([^/]+)(\/.*)?$/
// The pages outside the app, which belong to no organization (sign-in, registration, invitations, the server's own
// authorization pages, the content rules and the report of a
// public page, a page opened by its link or shown on its own): their addresses never carry one.
const OUTSIDE =
  /^\/((login|setup|invite|register|forgot|reset-password|verify-email|mail|oauth|as|rules|report|l|account\/delete)(\/|$)|shared\/)/

// The organization's slug and the path inside the app, from an address's path: `/o/acme/s/x` is `acme` and `/s/x`.
// The path inside is always one of this site: `/o/x//host` is `/host` (the slashes at its start are folded into one),
// and one that starts with a backslash (`/o/x/\\host`, which the browser reads as `//host`) is `/`. A path starting
// with `//` would be another site's address, which the history refuses to write (the tab would be left blank).
export function parseAddress(pathname: string): { slug: string | null; path: string } {
  const m = PREFIX.exec(pathname)
  if (!m) return { slug: null, path: pathname }
  let slug: string
  try {
    slug = decodeURIComponent(m[1])
  } catch {
    slug = m[1]
  }
  return { slug, path: insidePath(m[2]) }
}

// The path after `/o/{slug}`, made one of this site.
function insidePath(rest: string | undefined): string {
  if (!rest) return '/'
  const path = rest.replace(/^\/{2,}/, '/')
  return path.startsWith('/\\') ? '/' : path
}

// Whether an address's path names an organization and has, inside it, a path of another site (`/o/x//host`).
export function hasForeignInside(pathname: string): boolean {
  const rest = PREFIX.exec(pathname)?.[2]
  return rest !== undefined && (rest.startsWith('//') || rest.startsWith('/\\'))
}

// The address of a path inside the app, in an organization (the personal home: the path itself).
export function addressFor(slug: string | null | undefined, path: string): string {
  if (!slug || !path.startsWith('/') || path.startsWith('//')) return path
  // Already an address of an organization (a path taken from the browser's address): not twice.
  if (PREFIX.test(path)) return path
  return `/o/${encodeURIComponent(slug)}${path}`
}

const slugs = new Map<string, string | null>()
const note = (key: string, address: Pick<Location, 'pathname'>) => slugs.set(key, parseAddress(address.pathname).slug)

// The organization an address names: its slug, or null when it names none. With `key`, the address of that entry of the
// history; else, or for an entry the history has not seen, the browser's address now.
export function addressSlug(key?: string): string | null {
  const noted = key === undefined ? undefined : slugs.get(key)
  if (noted !== undefined) return noted
  return typeof window === 'undefined' ? null : parseAddress(window.location.pathname).slug
}

// Writes the address of the current entry again for another organization, in place: the router's location stays.
export function rewriteAddress(key: string, slug: string | null): void {
  writeAddressOrg(slug)
  const { path } = parseAddress(window.location.pathname)
  window.history.replaceState(
    window.history.state,
    '',
    addressFor(slug, path) + window.location.search + window.location.hash,
  )
  slugs.set(key, slug)
  addressRewritten()
}
// The browser's address, as the router sees it only with `/o/{slug}` on: for a place to come back to.
export function browserAddress(): string {
  return typeof window === 'undefined' ? '/' : window.location.pathname + window.location.search
}

// The same with what follows the `#`, for a place that must keep it (a heading, a section). Not on a link's page
// (`/l/{link}#{key}`): the key never goes into a return address.
export function hereAddress(): string {
  if (typeof window === 'undefined') return '/'
  return browserAddress() + (/^\/l\//.test(window.location.pathname) ? '' : window.location.hash)
}

// Whether the tab has been in the app for a moment: its first address may name no organization and still be an
// organization's (a plain link, a bookmark), and then the one the server remembers is meant; any address after that
// which names none is the personal home's, since the router writes the organization on every one it makes.
let settled = false
export const addressSettled = (): boolean => settled
export function settleAddress(on: boolean): void {
  settled = on
}

// The organization the router writes on the addresses it makes from now on (null: the personal home's).
let writing: string | null = null
export function writeAddressOrg(slug: string | null): void {
  writing = slug
}

const withOrg = <T extends To>(to: T): T => {
  if (writing === null) return to
  const path: Partial<Path> = typeof to === 'string' ? parsePath(to) : to
  if (!path.pathname?.startsWith('/') || OUTSIDE.test(path.pathname)) return to
  const pathname = addressFor(writing, path.pathname)
  if (typeof to === 'string') return `${pathname}${path.search ?? ''}${path.hash ?? ''}` as T
  return { ...(to as Partial<Path>), pathname } as T
}

// (A path that starts with `//` and names no organization is folded too: the router would write it back as it holds
// it, and the browser reads such a path as another site's.)
const without = <L extends Pick<Location, 'pathname'>>(loc: L): L => {
  const { slug, path } = parseAddress(loc.pathname)
  if (slug !== null) return { ...loc, pathname: path }
  return loc.pathname.startsWith('//') ? { ...loc, pathname: loc.pathname.replace(/^\/{2,}/, '/') } : loc
}

// The history of the browser, seen without `/o/{slug}`. What the router pushes is its own location, and the address
// is its mask (the router's own way of showing another address than the location it holds).
// The web view of iOS shows its own picture of the page before under the finger that goes back. Where the entry of that
// page says that the page looks after its scroll itself, and it was scrolled, it shows a white ground instead. So the
// entry that is left says otherwise, and the new one, and one that is come back to (lib/navPlaces), say it again. Not one
// that shows a secret: nothing asks for a picture of that.
function withPicture(push: () => void) {
  const { history } = window
  if (shellIdentity()?.platform !== 'ios' || history.scrollRestoration !== 'manual' || isPrivate()) return push()
  history.scrollRestoration = 'auto'
  try {
    push()
  } finally {
    history.scrollRestoration = 'manual'
  }
}

export function createOrgHistory(window?: Window) {
  const base = createBrowserHistory({ window })
  const layers = throughLayers(window ?? document.defaultView!)
  // A location that comes with a mask of its own (a change of organization) is written as it says.
  const masked = (to: Location | To): Location | To => {
    if (typeof to === 'string' || !('key' in to)) return to
    let out = to
    if (!to.mask) {
      const mask = withOrg({ pathname: to.pathname, search: to.search, hash: to.hash })
      if (mask.pathname !== to.pathname) out = { ...to, mask }
    }
    note(out.key, out.mask ?? out)
    return out
  }
  const read = (loc: Location): Location => {
    note(loc.key, loc.mask ?? loc)
    return without(loc)
  }
  return {
    get action() {
      return base.action
    },
    get location() {
      return read(base.location)
    },
    listen: (fn: Parameters<typeof base.listen>[0]) => base.listen((u) => fn({ ...u, location: read(u.location) })),
    createHref: (to: To) => base.createHref(withOrg(to)),
    createURL: base.createURL,
    encodeLocation: base.encodeLocation,
    push: (to: Location | To, state?: unknown) => {
      const at = masked(to) as Location
      layers.push(
        () => withPicture(() => base.push(at, state)),
        () => base.replace(at, state),
      )
    },
    replace: (to: Location | To, state?: unknown) => {
      const at = masked(to) as Location
      layers.replace(() => base.replace(at, state))
    },
    go: layers.go,
  } as ReturnType<typeof createBrowserHistory>
}

// The app's router on the browser, with the organization in its addresses. `codeAt` says what code a page needs, for a
// move that is not made while it cannot be read (lib/codeGate).
export function createOrgRouter(routes: RouteObject[], codeAt?: CodeAt) {
  const history = createOrgHistory()
  const gate = codeAt && codeGate(codeAt, history.go)
  const { listen } = history
  if (gate) history.listen = (fn) => listen((u) => gate.heard(u, (to) => fn(to as typeof u)))
  const router = createRouter({ history, routes, mapRouteProperties: defaultMapRouteProperties }).initialize()
  gate?.watch(router)
  return router
}
