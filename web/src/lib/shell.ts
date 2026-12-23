// The one place the web reads a shell (docs/design/apps.md §7.1): `window.petalbookShell`, never a framework's package.
// Without it, or with one of another shape or major version, the page is in a browser, and every wrapper does what a
// browser does: so a caller writes one line and never tests for the shell itself.

export interface PetalbookShell {
  bridge: 1
  platform: 'desktop' | 'ios' | 'android'
  os: 'windows' | 'macos' | 'linux' | 'ios' | 'android'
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

// The shell that is there, so that what was learned from one is not taken for another's.
export const shellNow = (): object | null => current()
export const inShell = () => current() !== null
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
export const setTitleBar = (bar: TitleBar) => call('titlebar.set', bar)
// Resolves when the menu closes.
export const popupMenu = (at: { x: number; y: number }) => call('menu.popup', at)
export const setShellTheme = (mode: 'light' | 'dark' | 'system') => void call('theme.set', { mode })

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
export const inPhoneApp = phoneShell

// Follows the shell's word on whether the window is the one in use; null where the shell does not say.
export function onAppFocus(handler: (focused: boolean) => void): (() => void) | null {
  if (!hasEvent('app.focus')) return null
  return current()!.on('app.focus', (payload) => {
    const focused = (payload as { focused?: unknown } | null)?.focused
    if (typeof focused === 'boolean') handler(focused)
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
}
export const setNavBar = (bar: NavBar) => void call('nav.bar', bar)

// Follows the presses of the shell's bar, and the room the shell takes at the bottom of the page (null for either: the
// shell does not send it).
export function onNavSelect(handler: (id: string) => void): (() => void) | null {
  if (!hasEvent('nav.select')) return null
  return current()!.on('nav.select', (payload) => {
    const id = (payload as { id?: unknown } | null)?.id
    if (typeof id === 'string') handler(id)
  })
}
export function onInsets(handler: (bottom: number) => void): (() => void) | null {
  if (!hasEvent('insets')) return null
  return current()!.on('insets', (payload) => {
    const bottom = (payload as { bottom?: unknown } | null)?.bottom
    if (typeof bottom === 'number' && Number.isFinite(bottom) && bottom >= 0) handler(bottom)
  })
}

// A shell that lists both goes back itself while a layer is open (apps.md §7.6, lib/layers): it is told whether one
// is, and sends `nav.back` for its own gesture, with when the finger came down (ms since 1970; not there for a gesture
// without a finger).
export const shellGoesBack = () => has('nav.layers') && hasEvent('nav.back')
export const setNavLayers = (open: boolean) => void call('nav.layers', { open })
export function onNavBack(handler: (began?: number) => void): (() => void) | null {
  if (!hasEvent('nav.back')) return null
  return current()!.on('nav.back', (payload) => {
    const began = (payload as { began?: unknown } | null)?.began
    handler(typeof began === 'number' && Number.isFinite(began) ? began : undefined)
  })
}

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
