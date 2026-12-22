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

export const inShell = () => current() !== null
export const has = (call: string) => current()?.calls.includes(call) ?? false
export const hasEvent = (event: string) => current()?.events.includes(event) ?? false

// A call the shell does not list is not made, and one that fails changes nothing: the page stays as it is.
async function call(name: string, payload: object): Promise<void> {
  if (!has(name)) return
  try {
    await current()!.call(name, payload)
  } catch {
    // The browser's behavior is to do nothing.
  }
}

export const setTitleBar = (bar: TitleBar) => call('titlebar.set', bar)
// Resolves when the menu closes.
export const popupMenu = (at: { x: number; y: number }) => call('menu.popup', at)
export const setShellTheme = (mode: 'light' | 'dark' | 'system') => void call('theme.set', { mode })

// Follows the shell's word on whether the window is the one in use; null where the shell does not say.
export function onAppFocus(handler: (focused: boolean) => void): (() => void) | null {
  if (!hasEvent('app.focus')) return null
  return current()!.on('app.focus', (payload) => {
    const focused = (payload as { focused?: unknown } | null)?.focused
    if (typeof focused === 'boolean') handler(focused)
  })
}
