// A stand-in for a shell (a desktop's, unless told otherwise), for tests only: `window.petalbookShell` (apps.md §7.1), and the area the window's
// controls leave free (navigator.windowControlsOverlay, and the variables titlebar.css reads it into). Never imported
// by the app.

export type Controls = 'left' | 'right' | 'both' | 'none'

export interface FakeShell {
  calls: { name: string; payload?: unknown }[]
  // Sends an event of the shell to the page.
  emit: (name: string, payload?: unknown) => void
  // Moves the controls, as a resize, full screen or another system's setting would. `during` is what the window's
  // width still is while the page is told.
  area: (controls: Controls, during?: { innerWidth: number }) => void
  // Puts an item into the outbox (`shared`), as another app's share would, and says so.
  share: (item: unknown) => void
  // What is in the outbox now.
  outbox: () => unknown[]
  // Ends the pending `menu.popup` calls: the menu closed.
  closeMenu: () => Promise<void>
  remove: () => void
}

export function installFakeShell(
  options: {
    calls?: string[]
    events?: string[]
    controls?: Controls
    bridge?: number
    // The app's version, in what the shell is (none: an older shell).
    version?: string
    reject?: boolean
    // What a call answers with, by its name (none: nothing). A function is asked at each call, with the payload.
    answers?: Record<string, unknown>
    platform?: 'desktop' | 'ios' | 'android'
    // Where the pages are: a desktop window of this computer's, unless told otherwise; a phone's app is at an account.
    place?: 'local' | 'account'
    // The shell receives shared content (§7.11): what waits at the start. `share.list` and `share.done` are answered
    // from it, and they and `share.waiting` are listed besides what `calls` and `events` name.
    shared?: unknown[]
    // What the page keeps clear once it has asked for the whole window (`statusbar.share`), as a phone's app sends it.
    // Before that the page is inside the safe area, and only what is at its bottom is told.
    insets?: { top: number; right: number; bottom: number; left: number; [more: string]: unknown }
  } = {},
): FakeShell {
  const calls: FakeShell['calls'] = []
  const listeners = new Map<string, Set<(p: unknown) => void>>()
  let menus: (() => void)[] = []
  let outbox: unknown[] = [...(options.shared ?? [])]
  const receiving = options.shared !== undefined
  const overlay = new EventTarget() as EventTarget & {
    visible: boolean
    getTitlebarAreaRect: () => { x: number; y: number; width: number; height: number }
  }
  const root = document.documentElement
  const area: FakeShell['area'] = (controls, during) => {
    const left = controls === 'left' || controls === 'both' ? 80 : 0
    const right = controls === 'right' || controls === 'both' ? 120 : 0
    const width = controls === 'none' ? 0 : window.innerWidth - left - right
    overlay.visible = controls !== 'none'
    overlay.getTitlebarAreaRect = () => ({ x: left, y: 0, width, height: controls === 'none' ? 0 : 55 })
    root.style.setProperty('--wco-x', `${left}px`)
    root.style.setProperty('--wco-w', `${width}px`)
    const after = window.innerWidth
    if (during) window.innerWidth = during.innerWidth
    overlay.dispatchEvent(new Event('geometrychange'))
    window.innerWidth = after
  }
  area(options.controls ?? 'right')
  // The last insets told: who comes later hears them at once.
  let told: unknown
  // The last of the keyboard, for who comes later: it is there, and does not move.
  let keyboard: object | undefined
  const emit = (name: string, payload?: unknown) => {
    if (name === 'insets') told = payload
    if (name === 'keyboard' && payload) keyboard = { ...payload, duration: 0 }
    listeners.get(name)?.forEach((h) => h(payload))
  }
  if (options.insets) told = { top: 0, right: 0, bottom: options.insets.bottom, left: 0 }
  Object.defineProperty(navigator, 'windowControlsOverlay', { configurable: true, value: overlay })
  ;(window as { petalbookShell?: unknown }).petalbookShell = {
    bridge: options.bridge ?? 1,
    ...(options.version === undefined ? {} : { version: options.version }),
    platform: options.platform ?? 'desktop',
    os: options.platform && options.platform !== 'desktop' ? options.platform : 'linux',
    place: options.place ?? (options.platform && options.platform !== 'desktop' ? 'account' : 'local'),
    calls: [
      ...(options.calls ?? ['titlebar.set', 'menu.popup', 'theme.set']),
      ...(receiving ? ['share.list', 'share.done'] : []),
    ],
    events: [...(options.events ?? []), ...(receiving ? ['share.waiting'] : [])],
    call: (name: string, payload?: unknown) => {
      calls.push({ name, payload })
      if (options.reject) return Promise.reject({ code: 'failed', message: 'no' })
      if (name === 'statusbar.share' && options.insets) emit('insets', options.insets)
      if (name === 'menu.popup') return new Promise<void>((done) => menus.push(done))
      const answer = options.answers?.[name]
      if (receiving && answer === undefined && name === 'share.list') return Promise.resolve({ items: [...outbox] })
      if (receiving && answer === undefined && name === 'share.done') {
        outbox = outbox.filter((item) => (item as { id: string }).id !== (payload as { id: string }).id)
        return Promise.resolve()
      }
      return typeof answer === 'function'
        ? Promise.resolve().then(() => (answer as (p: unknown) => unknown)(payload))
        : Promise.resolve(answer)
    },
    on: (name: string, handler: (p: unknown) => void) => {
      const set = listeners.get(name) ?? new Set()
      listeners.set(name, set.add(handler))
      if (name === 'insets' && told) handler(told)
      if (name === 'keyboard' && keyboard) handler(keyboard)
      return () => set.delete(handler)
    },
  }
  return {
    calls,
    area,
    emit,
    share: (item) => {
      outbox.push(item)
      emit('share.waiting', { count: outbox.length })
    },
    outbox: () => [...outbox],
    closeMenu: async () => {
      menus.forEach((done) => done())
      menus = []
      await Promise.resolve()
    },
    remove: () => {
      delete (window as { petalbookShell?: unknown }).petalbookShell
      delete (navigator as { windowControlsOverlay?: unknown }).windowControlsOverlay
      root.style.removeProperty('--wco-x')
      root.style.removeProperty('--wco-w')
    },
  }
}
