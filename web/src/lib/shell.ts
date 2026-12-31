// The one place the web reads a shell (docs/design/apps.md §7.1): `window.petalbookShell`, never a framework's package.
// Without it, or with one of another shape or major version, the page is in a browser, and every wrapper does what a
// browser does: so a caller writes one line and never tests for the shell itself.

import type { AppPalette } from './appColors'

export interface PetalbookShell {
  bridge: 1
  platform: 'desktop' | 'ios' | 'android'
  os: 'windows' | 'macos' | 'linux' | 'ios' | 'android'
  // The app's version: 1 to 4 numbers, with a pre-release or without (`1.4.0`, `1.4.0-beta.2`). An older shell has none.
  version?: string
  place: 'local' | 'account'
  calls: string[]
  events: string[]
  call(name: string, payload?: object): Promise<unknown>
  on(name: string, handler: (payload: unknown) => void): () => void
}

// The bar the system draws its window controls over: its height and the colors behind and of the controls.
export interface TitleBar {
  height: number
  color: string
  symbolColor: string
}

function current(): PetalbookShell | null {
  const s = (window as { petalbookShell?: Partial<PetalbookShell> }).petalbookShell
  if (s?.bridge !== 1 || !Array.isArray(s.calls) || !Array.isArray(s.events)) return null
  if (typeof s.call !== 'function' || typeof s.on !== 'function') return null
  return s as PetalbookShell
}

// What the shell is and runs on, without asking it: null in a browser.
export function shellIdentity(): { platform: string; os: string; bridge: number; version?: unknown } | null {
  const s = current()
  return s && { platform: s.platform, os: s.os, bridge: s.bridge, version: s.version }
}

// `shell.info` (apps.md §7.2): null in a browser, where the shell does not list it, and where it fails.
export interface ShellInfo {
  // The app's version.
  app: string
  // The app's build; an older shell says none.
  build?: string
  engine?: string
  channel?: 'development' | 'test' | 'release'
}
const CHANNELS = ['development', 'test', 'release'] as const
export async function shellInfo(): Promise<ShellInfo | null> {
  if (!has('shell.info')) return null
  try {
    const info = (await current()!.call('shell.info')) as Partial<ShellInfo> | null | undefined
    if (typeof info?.app !== 'string') return null
    return {
      app: info.app,
      build: typeof info.build === 'string' ? info.build : undefined,
      engine: info.engine,
      channel: CHANNELS.find((c) => c === info.channel),
    }
  } catch {
    return null
  }
}

// The shell that is there, so that what was learned from one is not taken for another's.
export const shellNow = (): object | null => current()
export const inShell = () => current() !== null
// Whether a page can have a window or tab of its own beside this one: in a browser, and in an app that says so.
export const opensWindows = () => !inShell() || has('window.open')
export const has = (call: string) => current()?.calls.includes(call) ?? false
export const hasEvent = (event: string) => current()?.events.includes(event) ?? false

// A call the shell does not list is not made, and one that fails changes nothing: the page stays as it is.
async function call(name: string, payload?: object): Promise<void> {
  if (!has(name)) return
  try {
    await current()!.call(name, payload)
  } catch {
    // The browser's behavior is to do nothing.
  }
}

// The interface works: it can be used (lib/appReady says when).
export const sayReady = () => void call('app.ready')
// The app may take its launch screen away.
export const sayShown = () => void call('app.shown')
export const setTitleBar = (bar: TitleBar) => call('titlebar.set', bar)
// Resolves when the menu closes.
export const popupMenu = (at: { x: number; y: number }) => call('menu.popup', at)

// A menu of the system's own at an entry of the shell's bar (apps.md §7.6): the page says what is in it, and is told
// what was chosen, null for nothing.
export interface MenuChoice {
  id: string
  label: string
  detail: string
  // Its name in the system's own set of icons.
  icon: { ios: string; android: string }
  disabled: boolean
}
export const choosesInShell = () => has('nav.bar') && has('menu.choose')
export async function chooseInShell(entry: string, choices: MenuChoice[]): Promise<string | null> {
  const a = (await current()!.call('menu.choose', { entry, choices })) as { id?: unknown } | null | undefined
  return typeof a?.id === 'string' ? a.id : null
}

export const setShellTheme = (mode: 'light' | 'dark' | 'system') => void call('theme.set', { mode })
// The colors of the chosen palette, light and dark, for what the shell draws itself.
export const setShellColors = (colors: AppPalette) => void call('theme.colors', colors)
// The language of the page's own words, a full tag: the shell's words are in it too.
export const setShellLanguage = (tag: string) => void call('language.set', { tag })

// Printing. A phone app's web view has `print` as well, but there it does nothing: a phone's shell prints, or nobody.
// A desktop's window prints as a browser does.
const phoneShell = () => {
  const platform = current()?.platform
  return platform === 'ios' || platform === 'android'
}
export const printsHere = () =>
  phoneShell() ? has('page.print') : typeof window !== 'undefined' && typeof window.print === 'function'
export async function printPage(): Promise<void> {
  if (phoneShell()) await call('page.print', {})
  else window.print()
}
// For what only a phone's shell, web view or engine has. Where the pages are is `inLocalPlace`, and what a shell can do
// is `has`: lib/phoneOnly.test.ts lists who asks for the phone, with the reason.
export const inPhoneApp = phoneShell

// Passkeys. A phone app's page is not at the server's address, so its web view can use none of the server's passkeys,
// though it has the API: only a shell that asks the system itself (`passkey.get` and `passkey.create`) can, and
// lib/webauthn then goes to it.
export const shellHasPasskeys = () => has('passkey.get') && has('passkey.create')
export const canUsePasskeys = () => !phoneShell() || shellHasPasskeys()
// `options` and the credential are the JSON the server speaks. A sheet that was closed ends as the browser's does.
export async function shellPasskey(what: 'get' | 'create', options: object): Promise<Record<string, unknown>> {
  try {
    const credential = await current()!.call(`passkey.${what}`, options)
    if (typeof credential === 'object' && credential !== null) return credential as Record<string, unknown>
  } catch (e) {
    if ((e as { code?: unknown } | null)?.code === 'canceled') throw new DOMException('canceled', 'NotAllowedError')
    throw e
  }
  throw new Error('no credential')
}

// --- places (docs/design/apps.md §6.8 and §7.2) ---
//
// A place is where the pages are: this device (`local`), or an account. A window or an app shows one at a time.
export interface Place {
  // On a phone the id is the kind.
  id: string
  kind: 'local' | 'account'
  // The person who is signed in; empty for the local place and when nobody is.
  name: string
  // The local place: it was opened before. An account: somebody is signed in.
  used: boolean
}
// There is another place, and the shell can show it. An older desktop's names its own alone, and cannot.
export const hasPlaces = () => has('places.list') && has('places.open')
// Empty where the shell does not say, and where it fails: then there is one place, this one.
export async function listPlaces(): Promise<Place[]> {
  if (!hasPlaces()) return []
  try {
    const list = await current()!.call('places.list')
    if (!Array.isArray(list)) return []
    return list.flatMap((p: Partial<Place> | null | undefined) => {
      const { id, kind, name, used } = p ?? {}
      if (typeof id !== 'string' || (kind !== 'local' && kind !== 'account')) return []
      return [{ id, kind, name: typeof name === 'string' ? name : '', used: used === true }]
    })
  } catch {
    return []
  }
}
// Shows another place, at `path` of the interface or where it was last. The page has saved what it holds before this.
// `opened`: the shell takes over, and the page goes. `newer`: a newer version of the app made what is there, and only an
// update opens it. In both other cases nothing was done.
export async function openPlace(id: string, path?: string): Promise<'opened' | 'newer' | 'failed'> {
  if (!has('places.open')) return 'failed'
  try {
    await current()!.call('places.open', path === undefined ? { id } : { id, path })
    return 'opened'
  } catch (e) {
    return (e as { code?: unknown } | null)?.code === 'newer' ? 'newer' : 'failed'
  }
}
// The page is the local place of a phone, for what its engine alone needs: there everything it asks for is below
// `/device/api`. A desktop's local place is served by its own engine, below `/api`, and is not this.
export const inDevicePlace = () => inPhoneApp() && current()?.place === 'local'
// The page is of pages that are on this device, on a phone or on a computer.
export const inLocalPlace = () => current()?.place === 'local'

// --- reminders (apps.md §7.2, "Reminders") ---
//
// A phone shows what the page hands it: the engine of the device fires nothing.
export interface ReminderItem {
  // The to-do's.
  id: string
  // The instant, RFC 3339 with an offset.
  at: string
  // The to-do's name (1 to 200 characters), and its space's or '' (at most 200).
  title: string
  body: string
  // Where a tap leads: the to-do's page, or `/todos` (at most 500 characters).
  path: string
}
export interface Reminding {
  // Whether the app may show notices; `unasked`: the system's question was never answered.
  notices: 'on' | 'off' | 'unasked'
  // Reminders come at the minute. False: on Android without the permission, up to about an hour late.
  exact: boolean
}
export const remindsByShell = () => has('reminders.set') && has('reminders.settings')
// `items` is the whole list of this place, soonest first, at most 100; [] clears it. `ask`: the person has just set a
// time, so the system's question may be asked. `asOf`: the server's time of the account's list, for the server's own notices
// to a phone. Null: there is no such shell, or it failed, and nothing is known.
export async function setReminders(items: ReminderItem[], ask?: boolean, asOf?: string): Promise<Reminding | null> {
  if (!remindsByShell()) return null
  try {
    const a = (await current()!.call('reminders.set', {
      items,
      ...(ask ? { ask: true } : {}),
      ...(asOf ? { asOf } : {}),
    })) as Partial<Reminding> | null | undefined
    const notices = a?.notices
    if (notices !== 'on' && notices !== 'off' && notices !== 'unasked') return null
    return { notices, exact: a?.exact === true }
  } catch {
    return null
  }
}
// --- notices of the system (apps.md §7.2, "Notices") ---
export interface Notice {
  // The shell shows each once, whichever window it hears of it from.
  id: string
  title: string
  body: string
  // Where a click leads.
  path: string
}
export const noticesByShell = () => has('notify.show')
export const showNotice = (notice: Notice) => call('notify.show', notice)
// Whether the person wants notices, and what the bell says: while no window of the place is open, the shell looks itself.
export const watchNotices = (on: boolean, unread: number) => call('notify.watch', { on, unread })
// What the system does with notices, by its own setting, or by what became of the last one where that cannot be read
// (docs/design/apps.md, "Notices"); `unknown`: nothing tells. Only of a shell that lists `notices.state`; null: it
// does not, or it failed, and nothing is known.
const NOTICES_STATES = ['on', 'off', 'unknown'] as const
export type NoticesState = (typeof NOTICES_STATES)[number]
const noticesStateOf = (a: unknown) =>
  NOTICES_STATES.find((s) => s === (a as { state?: unknown } | null)?.state) ?? null
export const tellsNoticesState = () => has('notices.state')
export async function noticesState(): Promise<NoticesState | null> {
  if (!tellsNoticesState()) return null
  try {
    return noticesStateOf(await current()!.call('notices.state'))
  } catch {
    return null
  }
}
export function onNoticesState(handler: (state: NoticesState) => void): (() => void) | null {
  if (!tellsNoticesState() || !hasEvent('notices.stateChanged')) return null
  return current()!.on('notices.stateChanged', (payload) => {
    const state = noticesStateOf(payload)
    if (state) handler(state)
  })
}

// --- notices to a closed app (apps.md §7.2, "Push") ---
//
// The app registers itself with the server; the page only says when, and shows how it stands. `unasked`: the system's
// question was never answered; `unavailable`: the device has no service that brings notices, or the server none for it.
const PUSH_STATES = ['on', 'off', 'unasked', 'unavailable'] as const
export type PushState = (typeof PUSH_STATES)[number]
export const pushesByShell = () => has('push.state') && has('push.enable')
// Null: there is no such shell, or it failed, and nothing is known.
async function pushAnswer(name: 'push.state' | 'push.enable'): Promise<PushState | null> {
  if (!pushesByShell()) return null
  try {
    const a = (await current()!.call(name)) as { state?: unknown } | null | undefined
    return PUSH_STATES.find((s) => s === a?.state) ?? null
  } catch {
    return null
  }
}
export const pushState = () => pushAnswer('push.state')
// Asks the system's one question where it was never answered, and registers.
export const enablePush = () => pushAnswer('push.enable')
// The notices still unread: the app takes the others off the screen.
export const keepsNotices = () => has('notices.keep')
export const keepNotices = (unread: string[]) => {
  if (keepsNotices()) void call('notices.keep', { unread })
}
// A notice arrived while the page is up: the bell is read again.
export function onNoticesChanged(handler: () => void): (() => void) | null {
  return hasEvent('notices.changed') ? current()!.on('notices.changed', () => handler()) : null
}

// The system's page for the app's notices, or Android's for exact times.
export const openReminderSettings = (of: 'notices' | 'exact') => void call('reminders.settings', { of })
// A tapped notice, or a link, leads to `path` in the page that is up.
export function onNavOpen(handler: (path: string) => void): (() => void) | null {
  if (!hasEvent('nav.open')) return null
  return current()!.on('nav.open', (payload) => {
    const path = (payload as { path?: unknown } | null)?.path
    if (typeof path === 'string' && path.startsWith('/') && !path.startsWith('//')) handler(path)
  })
}

// --- the account of an app (apps.md §7.2, "Signing in") ---
//
// The app holds the credential, and the page a session made from it. These say what became of what was asked, as the
// page goes on by it; each is only for a shell that lists it, which the caller asks first.

// The system's sign-in sheet over the app: a provider's sign-in, or an organization's.
export interface SheetAnswer {
  result: 'signedIn' | 'canceled' | 'failed'
  // Why it failed, as the server names it.
  code?: string
}
async function sheet(name: string, payload: object): Promise<SheetAnswer> {
  try {
    const a = (await current()!.call(name, payload)) as Partial<SheetAnswer> | null | undefined
    if (a?.result === 'signedIn' || a?.result === 'canceled') return { result: a.result }
    return { result: 'failed', ...(typeof a?.code === 'string' ? { code: a.code } : {}) }
  } catch {
    return { result: 'failed' }
  }
}
export interface ProviderSignIn {
  // Its slug.
  provider: string
  // What the person typed, for the provider to begin with.
  address?: string
  // The token of the invitation it accepts.
  invite?: string
  // The ticket of a link to the account that is signed in (api.startLink), or of a verification of the session
  // (api.startReverifySignIn).
  link?: string
  // The provider's own `native` (GET /api/auth/providers): a shell that knows it shows Apple's sheet, not the web's.
  native?: 'apple'
}
// That member of a provider, when it has one, to be spread into what the shell is asked.
export const nativeOf = (p?: { native?: 'apple' }) => (p?.native ? { native: p.native } : {})
export const signsInByShell = () => has('signin.external')
export const externalSignIn = (way: ProviderSignIn) => sheet('signin.external', way)
// The person who is signed in signs in again at a provider, or proves the sign-in an organization (its slug) asks for.
export const reauthenticates = () => has('account.reauthenticate')
export const reauthenticate = (what: { provider: string; tenant?: string; native?: 'apple' }) =>
  sheet('account.reauthenticate', what)

// The sign-in that the page took to its end becomes the app's, or what it still needs.
export type Finished =
  | { result: 'done' }
  | { result: 'failed'; code?: string }
  | { needs: 'password' | 'passkey' }
  | { needs: 'terms'; terms: unknown }
export const finishesSignIn = () => has('signin.finish')
export async function finishSignIn(): Promise<Finished> {
  try {
    const a = ((await current()!.call('signin.finish')) ?? {}) as Record<string, unknown>
    if (a.result === 'done') return { result: 'done' }
    if (a.needs === 'password' || a.needs === 'passkey') return { needs: a.needs }
    if (a.needs === 'terms') return { needs: 'terms', terms: a }
    return { result: 'failed', ...(typeof a.code === 'string' ? { code: a.code } : {}) }
  } catch {
    return { result: 'failed' }
  }
}

// `ended`: the app has no credential, or the server takes it no more. What failed otherwise is no such word: a page must
// not be taken away because of it.
export type AccountAnswer = 'ok' | 'ended' | 'offline'
async function account(
  name: string,
  payload?: object,
  look?: (answer: Record<string, unknown>) => void,
): Promise<AccountAnswer> {
  try {
    const answer = ((await current()!.call(name, payload)) ?? {}) as Record<string, unknown>
    look?.(answer)
    const { result } = answer
    return result === 'ok' || result === 'ended' ? result : 'offline'
  } catch {
    return 'offline'
  }
}
// Before the page asks for a session of its own: the app begins a sign-in, or goes on with the one it has begun.
// `again`: the server no longer knows that one. `refused`: the server takes no app, or not this one.
export const beginsSignIn = () => has('account.signIn')
export async function beginSignIn(again = false): Promise<{ result: AccountAnswer | 'refused'; code?: string }> {
  let refused: { code?: string } | undefined
  const result = await account('account.signIn', again ? { again: true } : {}, (a) => {
    if (a.result === 'refused') refused = typeof a.code === 'string' ? { code: a.code } : {}
  })
  return refused ? { result: 'refused', ...refused } : { result }
}
// The page's session ended: the app makes another from its credential.
export const renewsSession = () => has('account.renew')
export const renewSession = () => account('account.renew')

// Ends the sign-in of the app, the page's session with it, or one that is not finished. Rejects when it did not.
// `keep`: the page has asked, and texts that were not sent stay on this device. A shell that can do that says so; another
// one takes everything of the person away.
// `changes`: what becomes of changes in the spaces kept here that the server does not have, for a shell that keeps spaces
// (below). `send`: there are none, as the page has sent them; the shell refuses while there is one. `export`: it saves them
// as files first, and rejects when that was not done. `discard`: the person deletes them, as they were shown them.
// `everything`: they were told that nothing can be shown, and have all of it deleted. Only a shell that says so is told; it
// passes that on at once, and never notes it (docs/design/apps.md, §7.2).
// `leave`: a newer version of the app made what is kept, which nobody can look at here. The spaces stay on the device as they
// are, and the person is signed out. For a shell that says so.
export type LeaveChanges = 'send' | 'export' | 'discard' | 'leave'
export const signsOutByShell = () => has('account.signOut')
export const keepsAtSignOut = () => !signsOutByShell() || has('account.signOut.keep')
export const exportsAtSignOut = () => keepsSpaces() && has('account.signOut.export')
export const leavesAtSignOut = () => keepsSpaces() && has('account.signOut.leave')
export async function signOutByShell(keep: boolean, changes: LeaveChanges = 'send', everything = false): Promise<void> {
  const said = {
    ...(has('account.signOut.keep') ? { keep } : {}),
    ...(keepsSpaces() ? { changes } : {}),
    ...(everything && keepsSpaces() && has('account.signOut.everything') ? { everything } : {}),
  }
  await (Object.keys(said).length ? current()!.call('account.signOut', said) : current()!.call('account.signOut'))
}

// Ends the sending of a sign-out that is under way, which rejects with `canceled` when nobody was signed out.
export const stopsSignOut = () => has('account.signOut.cancel')
export const stopSignOut = () =>
  void current()!
    .call('account.signOut.cancel')
    .catch(() => undefined)

// --- spaces kept on the device (docs/design/milestones/server-spaces-offline.md, §7) ---
//
// An app with an engine for the account lists `copies.set` and `copies.changed`, on a phone and on a computer. What there
// is to know of the copies is asked of the engine itself (api/engine).
export const keepsSpaces = () => has('copies.set') && hasEvent('copies.changed')
export const onCopiesChanged = (handler: () => void): (() => void) | null =>
  keepsSpaces() ? current()!.on('copies.changed', handler) : null
export type Kept = 'done' | 'unsent' | 'full' | 'failed'
// A space is kept from now on, or its copy is removed. `unsent`: the copy may be the last one of what is in it, and nothing
// was removed; with `sure` the person was told. `full`: this device has no room for it.
export async function setCopy(space: string, keep: boolean, sure = false): Promise<Kept> {
  if (!keepsSpaces()) return 'failed'
  try {
    await current()!.call('copies.set', { space, keep, ...(sure ? { sure } : {}) })
    return 'done'
  } catch (e) {
    const code = (e as { code?: unknown } | null)?.code
    return code === 'unsent' ? 'unsent' : code === 'disk_full' ? 'full' : 'failed'
  }
}
// The app saves what a kept space has that the server does not, and the texts kept beside it, as files; the person says
// where. `canceled`: they did not.
export const exportsCopies = () => keepsSpaces() && has('copies.export')
export async function exportCopy(space: string): Promise<'done' | 'canceled' | 'failed'> {
  try {
    await current()!.call('copies.export', { space })
    return 'done'
  } catch (e) {
    return (e as { code?: unknown } | null)?.code === 'canceled' ? 'canceled' : 'failed'
  }
}
// The app starts an engine that stays stopped. Whether it is there again.
export const restartsEngine = () => has('engine.restart')
export const restartEngine = (): Promise<boolean> =>
  current()!
    .call('engine.restart')
    .then(
      () => true,
      () => false,
    )
// The engine is asked over the bridge, where the web view hands it no bodies.
export interface EngineAnswer {
  status: number
  headers?: Record<string, string>
  body?: string
}
export const asksEngine = () => has('engine.request')
export const engineRequest = (request: { method: string; path: string; headers: object; body: string }) =>
  current()!.call('engine.request', request) as Promise<EngineAnswer | null | undefined>

// Whose the app is now, by id (null: nobody's).
export function onAccountChanged(handler: (user: string | null) => void): (() => void) | null {
  if (!hasEvent('account.changed')) return null
  return current()!.on('account.changed', (payload) => {
    const user = (payload as { user?: unknown } | null)?.user
    if (typeof user === 'string' || user === null) handler(user)
  })
}

// How many texts are on this device alone: a shell asks before it takes them away.
export const saysUnsent = () => has('unsent.changed')
export const setUnsent = (count: number) => void call('unsent.changed', { count })

// A phone's app comes to the front, or goes.
export function onAppState(handler: (active: boolean) => void): (() => void) | null {
  if (!hasEvent('app.state')) return null
  return current()!.on('app.state', (payload) => {
    const active = (payload as { active?: unknown } | null)?.active
    if (typeof active === 'boolean') handler(active)
  })
}

// Follows the shell's word on whether the window is the one in use; null where the shell does not say.
export function onAppFocus(handler: (focused: boolean) => void): (() => void) | null {
  if (!hasEvent('app.focus')) return null
  return current()!.on('app.focus', (payload) => {
    const focused = (payload as { focused?: unknown } | null)?.focused
    if (typeof focused === 'boolean') handler(focused)
  })
}

// A command chosen in the app's menu bar, or by its shortcut; null where the shell sends none.
export function onMenuCommand(handler: (id: string) => void): (() => void) | null {
  if (!hasEvent('menu.command')) return null
  return current()!.on('menu.command', (payload) => {
    const id = (payload as { id?: unknown } | null)?.id
    if (typeof id === 'string') handler(id)
  })
}

// The bar at the bottom of a phone, drawn by the shell (lib/navEntries has its entries). A shell that lists `nav.bar`
// draws it, and the web then draws none.
export interface NavBar {
  // The entry the page belongs to.
  active: string
  // Whether the bar is on the screen now.
  visible: boolean
  // What is unread, for the count on Notifications (0: none).
  unread: number
  // Whether the page now may take a quick note.
  canCreate: boolean
  // Whether the page keeps the bar's height free, also while the bar is not on the screen (under a dialog). False on
  // a document page and from 768 px.
  room?: boolean
  // A new version of the app is ready and was not put off: the dot on "Me".
  updateReady?: boolean
}
export const setNavBar = (bar: NavBar) => void call('nav.bar', bar)

// Follows the presses of the shell's bar (null: the shell does not send them).
export function onNavSelect(handler: (id: string) => void): (() => void) | null {
  if (!hasEvent('nav.select')) return null
  return current()!.on('nav.select', (payload) => {
    const id = (payload as { id?: unknown } | null)?.id
    if (typeof id === 'string') handler(id)
  })
}

// What the page keeps clear, in CSS px (apps.md §7.8). `row` is the row at the top that the system's status lies in and
// the top bar can share: the status takes `right` of it. `corner` is how far in the round corners of the screen reach.
// `bar` is where the shell draws its bar (`nav.bar`): at the bottom, over the page, or in a strip at the side.
// `controls` is the part of the window's top, inside `top`, that the system's window buttons stand in: `left` and `right`
// of it are theirs, and the rest is for the page's first row.
export interface WindowControls {
  top: number
  height: number
  left: number
  right: number
}
export interface Insets {
  top: number
  right: number
  bottom: number
  left: number
  row: { top: number; height: number; right: number } | null
  controls: WindowControls | null
  corner: number
  bar: 'side' | 'bottom'
}
const length = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0

function controlsOf(v: unknown): WindowControls | null {
  const { top, height, left, right } = (v ?? {}) as Record<string, unknown>
  if (!length(top) || !length(height) || height === 0) return null
  const sides = { left: length(left) ? left : 0, right: length(right) ? right : 0 }
  return sides.left || sides.right ? { top, height, ...sides } : null
}

function insetsOf(payload: unknown): Insets | null {
  const all = (payload ?? {}) as Record<string, unknown>
  if (!length(all.bottom)) return null
  const or0 = (v: unknown) => (length(v) ? v : 0)
  const row = (all.row ?? {}) as Record<string, unknown>
  const { top, height, right } = row
  return {
    top: or0(all.top),
    right: or0(all.right),
    bottom: all.bottom,
    left: or0(all.left),
    row: length(top) && length(height) && height > 0 && length(right) ? { top, height, right } : null,
    controls: controlsOf(all.controls),
    corner: or0(all.corner),
    bar: all.bar === 'side' ? 'side' : 'bottom',
  }
}

export function onInsets(handler: (insets: Insets) => void): (() => void) | null {
  if (!hasEvent('insets')) return null
  return current()!.on('insets', (payload) => {
    const insets = insetsOf(payload)
    if (insets) handler(insets)
  })
}

// The page takes the whole window, the system's status over it, and keeps clear of what `insets` says. A shell turns it
// off again with every new document. One that does not say the insets is not asked.
export const sharesStatusBar = () => has('statusbar.share') && hasEvent('insets')
export const shareStatusBar = () => void call('statusbar.share', { on: true })

// What a phone's keyboard covers at the bottom of the page, where the shell says it better than the visual viewport.
export function onKeyboardFrame(handler: (bottom: number) => void): (() => void) | null {
  if (!hasEvent('keyboard.frame')) return null
  return current()!.on('keyboard.frame', (payload) => {
    const bottom = (payload as { bottom?: unknown } | null)?.bottom
    if (length(bottom)) handler(bottom)
  })
}

// A phone's keyboard as it begins to come, go or change its height (apps.md §7.8, lib/keyboardMove): how much of the page
// it will cover from the bottom, in CSS px (0: it goes), and how it moves there.
export type KeyboardCurve = 'system' | [number, number, number, number]
export interface KeyboardMessage {
  height: number
  // In ms.
  duration: number
  curve: KeyboardCurve
  // How long ago the system announced it, in ms: 0 where the shell does not say when.
  age: number
}
function curveOf(v: unknown): KeyboardCurve {
  // (As CSS writes it is understood too.)
  const text = typeof v === 'string' ? /^cubic-bezier\(([^)]*)\)$/.exec(v.trim()) : null
  const four: unknown = text ? text[1]!.split(',').map(Number) : v
  if (!Array.isArray(four) || four.length !== 4 || !four.every((n) => typeof n === 'number' && Number.isFinite(n)))
    return 'system'
  const [x1, y1, x2, y2] = four as [number, number, number, number]
  return x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1 ? 'system' : [x1, y1, x2, y2]
}
// No keyboard takes longer: a number in another unit would leave the page waiting.
const KEYBOARD_LONGEST = 2000
// Nor is a message longer on its way: a number beyond that is of another clock.
const LATEST = 300
export function onKeyboard(handler: (message: KeyboardMessage) => void): (() => void) | null {
  if (!hasEvent('keyboard')) return null
  return current()!.on('keyboard', (payload) => {
    const { height, duration, curve, began } = (payload ?? {}) as Record<string, unknown>
    if (!length(height)) return
    const late = typeof began === 'number' ? Date.now() - began : 0
    handler({
      height,
      duration: length(duration) ? Math.min(duration, KEYBOARD_LONGEST) : 0,
      curve: curveOf(curve),
      age: late > 0 && late <= LATEST ? late : 0,
    })
  })
}

// Whether a keyboard of its own is connected to the device, so that none comes on the screen (apps.md §7.8).
export function onHardwareKeyboard(handler: (present: boolean) => void): (() => void) | null {
  if (!hasEvent('keyboard.hardware')) return null
  return current()!.on('keyboard.hardware', (payload) => {
    const present = (payload as { present?: unknown } | null | undefined)?.present
    if (typeof present === 'boolean') handler(present)
  })
}

// A shell that lists both goes back itself while a layer is open (apps.md §7.6, lib/layers): it is told whether one
// is, and sends `nav.back` for its own gesture, with when the finger came down (ms since 1970; not there for a gesture
// without a finger), and a number of its own that the answer repeats (an older shell sends none).
export const shellGoesBack = () => has('nav.layers') && hasEvent('nav.back')
export const setNavLayers = (open: boolean) => void call('nav.layers', { open })
const numberIn = (payload: unknown, name: string): number | undefined => {
  const v = (payload as Record<string, unknown> | null | undefined)?.[name]
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}
export function onNavBack(handler: (began?: number, n?: number) => void): (() => void) | null {
  if (!hasEvent('nav.back')) return null
  return current()!.on('nav.back', (payload) => handler(numberIn(payload, 'began'), numberIn(payload, 'n')))
}

// The gesture itself, while a layer is open: how far the finger has come, 0 to 1, and from which side (apps.md §7.6,
// lib/backing). It is a part of `nav.layers`: a shell that goes back in the history has no use for it.
export interface NavBacking {
  phase: 'begin' | 'move' | 'cancel'
  progress: number
  edge: 'left' | 'right'
}
export function onNavBacking(handler: (backing: NavBacking) => void): (() => void) | null {
  if (!shellGoesBack() || !hasEvent('nav.backing')) return null
  return current()!.on('nav.backing', (payload) => {
    const { phase, progress, edge } = (payload ?? {}) as Record<string, unknown>
    if (phase !== 'begin' && phase !== 'move' && phase !== 'cancel') return
    const far = typeof progress === 'number' && Number.isFinite(progress) ? progress : phase === 'cancel' ? 0 : null
    if (far === null) return
    handler({ phase, progress: Math.min(1, Math.max(0, far)), edge: edge === 'right' ? 'right' : 'left' })
  })
}

// What back would do now, for a shell that goes back itself with a page as well (apps.md §7.6). `web`: it closes a layer
// or takes a step inside the page, which the web draws. `shell`: another page. `asks`: the page may stay after a question.
export interface NavBackState {
  does: 'none' | 'web' | 'shell'
  asks: boolean
}
export const shellGoesBackPages = () => shellGoesBack() && has('nav.back.state')
export const setNavBackState = (state: NavBackState) => void call('nav.back.state', state)

// For a shell that keeps pictures of pages (apps.md §7.6): which entry of the history is on the screen, how far down, and
// a text that changes with whatever makes older pictures wrong. And what became of a `nav.back` that was for a page.
export interface NavPage {
  key: string
  // Its place in the history, from 0.
  index: number
  scroll: number
  scope: string
  // It shows a secret once (lib/privateEntry): no picture of it is kept.
  private?: true
  // The gesture back leads to no page before it (lib/navEntries, isFirstPath).
  first?: true
  // Only when another entry comes on the screen: how the page goes (none: no motion), and, with a motion, when it
  // started (`Date.now()`).
  how?: 'open' | 'back' | 'none'
  began?: number
  // How long it takes, and the four numbers of its cubic Bézier.
  ms?: number
  curve?: number[]
}
export const setNavPage = (page: NavPage) => void call('nav.page', page)
// Its picture, or the plain ground in place of one, is taken away. A shell that does not say so is given 4 s.
export const saysPictureGone = () => hasEvent('nav.back.gone')
export function onNavBackGone(handler: (n?: number) => void): (() => void) | null {
  if (!saysPictureGone()) return null
  return current()!.on('nav.back.gone', (payload) => handler(numberIn(payload, 'n')))
}
export type NavBackResult = 'arrived' | 'stayed' | 'asking'
export const setNavBackDone = (result: NavBackResult, n?: number) =>
  void call('nav.back.done', n === undefined ? { result } : { result, n })

// The downloads are the shell's (apps.md §7.7): it keeps the list and draws it, and the web draws an icon that opens it.
export const keepsDownloads = () => has('downloads.show') && hasEvent('downloads.changed')
export function onDownloadsChanged(handler: (payload: unknown) => void): (() => void) | null {
  if (!hasEvent('downloads.changed')) return null
  return current()!.on('downloads.changed', handler)
}
// What the icon shows now; null where the shell does not say.
export async function downloadsState(): Promise<unknown> {
  if (!has('downloads.state')) return null
  try {
    return await current()!.call('downloads.state', {})
  } catch {
    return null
  }
}
// The icon's rectangle in CSS px of the page: the shell opens its list by it, or closes the one that is open.
export const showDownloads = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }) =>
  void call('downloads.show', { x, y, width, height })

// --- sharing through the system (apps.md §7.11) ---
//
// What is sent is checked by the caller (lib/sendOut) and again by the shell.
export interface ShareOut {
  // Names it for the sheet; not part of the text.
  title?: string
  text?: string
  url?: string
  // Addresses of this place, as the page would open them. Either these, or `text`, `url` or both.
  files?: { path: string; name: string }[]
  // Alone: the shell makes a PDF of the page shown, with its print layout, and answers when the file is whole.
  pdf?: { name: string }
  // What was pressed, in CSS px: a sheet at a place (an iPad's) points at it.
  at: { x: number; y: number; width: number; height: number }
}
export type ShareFailure = 'denied' | 'offline' | 'gone' | 'too_large' | 'disk_full' | 'failed'
const SHARE_FAILURES: ShareFailure[] = ['denied', 'offline', 'gone', 'too_large', 'disk_full']
export const opensShareSheet = () => has('share.open')
export const sharesPdf = () => opensShareSheet() && has('share.open.pdf')
// Null once the system's sheet is open. What is chosen there, or whether anything is, the page never learns.
export async function openShareSheet(out: ShareOut): Promise<ShareFailure | null> {
  if (!opensShareSheet()) return 'failed'
  try {
    await current()!.call('share.open', out)
    return null
  } catch (e) {
    const code = (e as { code?: unknown } | null)?.code
    return SHARE_FAILURES.find((known) => known === code) ?? 'failed'
  }
}

// What another app shared with this one, kept by the shell until the page says it is done with.
export interface SharedFile {
  n: number
  name: string
  type: string
  size: number
}
export interface SharedRefusal {
  name: string
  why: 'too_large' | 'unreadable' | 'too_many'
}
// Where shared content goes, always of this place: the person's drop area, or a space (its inbox without a folder;
// '' is the root of the space).
export type ShareTo = { kind: 'drop' } | { kind: 'space'; space: string; folder?: string }
export interface SharedItem {
  id: string
  at: number
  // The person has seen it and pressed Save, so `to` is there.
  checked: boolean
  // What they chose; without `checked`, what the box starts with.
  to?: ShareTo
  text?: string
  html?: string
  url?: string
  title?: string
  files: SharedFile[]
  refused?: SharedRefusal[]
}
export const receivesShared = () => has('share.list') && has('share.done') && hasEvent('share.waiting')

const object = (v: unknown) => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {})
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const count = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0

// Only one of the two shapes, and nothing else of it. Anything else is no destination.
function shareToOf(v: unknown): ShareTo | undefined {
  const { kind, space, folder } = object(v)
  if (kind === 'drop') return { kind }
  if (kind !== 'space' || typeof space !== 'string' || !space) return undefined
  if (folder === undefined) return { kind, space }
  return typeof folder === 'string' ? { kind, space, folder } : undefined
}

// An item may be the only copy of what is in it: one that can be named is never passed over, whatever else is wrong
// with it, and nothing in it is cut. Only a whole one counts as looked at.
function sharedItemOf(v: unknown): SharedItem | null {
  const all = object(v)
  const { id, at, to, checked } = all
  if (typeof id !== 'string' || !/^[a-z0-9-]{1,64}$/.test(id)) return null
  let whole = true
  const files = list(all.files).flatMap((f) => {
    const { n, name, type, size } = object(f)
    if (!count(n)) {
      whole = false
      return []
    }
    return [{ n, name: String(name ?? ''), type: String(type ?? ''), size: count(size) ? size : 0 }]
  })
  const refused = list(all.refused).map((r): SharedRefusal => {
    const { name, why } = object(r)
    return {
      name: String(name ?? ''),
      why: why === 'too_large' || why === 'too_many' ? why : 'unreadable',
    }
  })
  const item: SharedItem = { id, at: count(at) ? at : 0, checked: false, files }
  const chosen = shareToOf(to)
  if (chosen) item.to = chosen
  for (const member of ['text', 'html', 'url', 'title'] as const) {
    const value = all[member]
    if (typeof value === 'string') item[member] = value
  }
  if (item.url !== undefined && !/^https?:\/\//i.test(item.url)) {
    delete item.url
    whole = false
  }
  if (refused.length) item.refused = refused
  item.checked = whole && checked === true && item.to !== undefined
  return item
}

// Oldest first. Null where the shell does not say, and where it fails: then nothing is known of what waits.
export async function listShared(): Promise<SharedItem[] | null> {
  if (!receivesShared()) return null
  try {
    const { items } = object(await current()!.call('share.list'))
    if (!Array.isArray(items)) return null
    return items.flatMap((v) => sharedItemOf(v) ?? []).sort((a, b) => a.at - b.at)
  } catch {
    return null
  }
}
// The item is deleted: only when all of it that was wanted is kept elsewhere, or the person said to. False: it may
// still be there.
export async function doneShared(id: string): Promise<boolean> {
  if (!receivesShared()) return false
  try {
    await current()!.call('share.done', { id })
    return true
  } catch {
    return false
  }
}
export function onShareWaiting(handler: (waiting: number) => void): (() => void) | null {
  if (!receivesShared()) return null
  return current()!.on('share.waiting', (payload) => {
    const { count: waiting } = object(payload)
    if (count(waiting)) handler(waiting)
  })
}
// Where the shell serves the bytes of a shared file.
export const sharedFileAddress = (id: string, n: number) => `/device/share/${id}/${n}`

// For a shell whose own sheet chooses the destination: the whole list of this place, replacing the last.
export interface ShareTargets {
  // Absent: there is no drop area here. `room` is what was free; 0 days: never deleted.
  drop?: { maxFile: number; room?: number; days?: 0 | 1 | 7 | 30 }
  // Each with an inbox where the person may write.
  spaces: { id: string; name: string }[]
  // Chosen lately, of the spaces above.
  folders?: { space: string; folder: string }[]
  // What each kind of item starts with.
  chosen?: { files?: ShareTo; text?: ShareTo }
  // The largest file of a page, in bytes.
  maxFile?: number
}
export const takesShareTargets = () => has('share.targets')
export function setShareTargets({ spaces, folders, ...rest }: ShareTargets) {
  const told = spaces.slice(0, 50).map(({ id, name }) => ({ id, name: Array.from(name).slice(0, 200).join('') }))
  // A folder's path is never cut: a shorter one would be another folder.
  const recent = folders
    ?.filter(({ space, folder }) => Array.from(folder).length <= 1024 && told.some((t) => t.id === space))
    .slice(0, 5)
  return call('share.targets', { ...rest, spaces: told, ...(recent && { folders: recent }) })
}

// The app's own updates (docs/design/apps.md §7.9): an app that lists every one of these keeps itself up to date,
// whatever it runs on, and only there is anything of it shown. It may list `update.store` too, and then its own updates
// are what the page offers.
export const hasUpdates = () =>
  has('update.state') &&
  has('update.check') &&
  has('update.download') &&
  has('update.restart') &&
  hasEvent('update.changed')

export function onUpdateChanged(handler: (payload: unknown) => void): (() => void) | null {
  if (!hasUpdates()) return null
  return current()!.on('update.changed', handler)
}
// These answer with the state; null where the call is not there or fails.
export async function updateCall(name: 'update.state' | 'update.check' | 'update.download'): Promise<unknown> {
  if (!has(name)) return null
  try {
    return await current()!.call(name)
  } catch {
    return null
  }
}
// An app from a store is updated there: the shell opens its own page in it. It knows which; the page never does.
export const opensStore = () => has('update.store')
export const openStore = (): Promise<boolean> =>
  current()!
    .call('update.store')
    .then(
      () => true,
      () => false,
    )
// Restarts into the version that is ready. The answer may not come, as the page is closed; a refusal is thrown.
export const restartToUpdate = () => current()!.call('update.restart')
