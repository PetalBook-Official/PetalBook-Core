// Shared pieces for the rendering tests: a fixture server behind `fetch`, the
// providers the app wraps its pages in, and a router whose location can be read.

import { forgetKept } from '@/lib/kept'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import {
  createMemoryRouter,
  MemoryRouter,
  Outlet,
  RouterProvider,
  useLocation,
  type InitialEntry,
  type RouteObject,
} from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { api, markSignedIn } from '@/api/client'
import { forgetSpace, tabSpace } from '@/api/hooks'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import type { FixtureOptions } from '@/api/fixtures/data/model'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { installFakeXhr } from '@/testing/fakeXhr'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import { NoticeHost } from '@/components/layout/Notice'
import { ReverifyHost } from '@/components/auth/ReverifyDialog'
import { activeTenantClient } from '@/lib/tenantClient'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ThemeProvider } from '@/providers/theme'

// What a mounted page was given: the fixture server (src/api/fixtures).
export interface Mounted {
  fx: FixtureServer
  host: HTMLElement
  root: Root
  qc: QueryClient
  requests: {
    method: string
    url: string
    body?: string
    signal?: AbortSignal | null
    scope?: string | null
    viewAs?: string | null
    client?: string | null
    tenant: string | null
  }[]
  unmount: () => Promise<void>
}
export type FxMounted = Mounted

// jsdom has no resize observers or scrolling, and setup.ts takes its media queries away; the components ask for them.
export function installDomShims() {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    onchange: null,
  })) as typeof window.matchMedia
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Element.prototype.scrollIntoView ??= () => {}
  // Nothing is laid out, so nothing is at any point (lib/keepPlace asks a moment after a page was drawn).
  document.elementFromPoint ??= () => null
}

// Shows where the router is, for assertions.
export function LocationProbe() {
  const l = useLocation()
  return (
    <div data-testid="location" data-state={JSON.stringify(l.state ?? null)}>
      {l.pathname + l.search + l.hash}
    </div>
  )
}
export const locationText = () => document.querySelector('[data-testid="location"]')?.textContent ?? ''
export const locationState = () =>
  JSON.parse(document.querySelector('[data-testid="location"]')?.getAttribute('data-state') ?? 'null')

export interface MountOptions {
  // Where to start; a function is given the server, for a scene made first.
  entries?: InitialEntry[] | ((server: FixtureServer) => InitialEntry[])
  index?: number
  signIn?: boolean
  // Reads nothing again only because the page is looked at again, as the app (App.tsx).
  quietFocus?: boolean
  // How long a request is held back: a number of milliseconds, or until the promise settles (a request the test lets
  // go when it is ready, so no clock decides the order).
  delay?: (method: string, url: string) => number | Promise<unknown>
  // A data router with these routes, for what needs one (`useBlocker`); `ui` is then not used.
  routes?: RouteObject[]
  // What the fixture server plays; `true` for the defaults.
  fixtures: FixtureOptions | true
}

export async function mount(ui: ReactNode, options: MountOptions): Promise<Mounted> {
  const now = () => Date.now()
  const fx = createFixtureServer({ now, ...(options.fixtures === true ? {} : options.fixtures) })
  const scene = options.entries ?? ['/']
  const requests: Mounted['requests'] = []
  const real = globalThis.fetch
  const mocked = fixtureFetch(fx)
  // Every request is noted when it is made; some can be held back, so one can
  // be seen to be canceled while it is on its way.
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
    const method = init?.method ?? 'GET'
    requests.push({
      method,
      url,
      body: typeof init?.body === 'string' ? init.body : undefined,
      signal: init?.signal,
      scope: new Headers(init?.headers).get('petalbook-scope'),
      viewAs: new Headers(init?.headers).get('petalbook-view-as'),
      client: new Headers(init?.headers).get('petalbook-client'),
      tenant: new Headers(init?.headers).get('x-petalbook-tenant'),
    })
    const ms = options.delay?.(method, url) ?? 0
    // `Infinity` holds the request until it is canceled, so no clock decides whether it is still on its way.
    if (typeof ms !== 'number' || ms > 0)
      await new Promise<void>((resolve, reject) => {
        const timer =
          typeof ms !== 'number'
            ? void ms.then(() => resolve())
            : Number.isFinite(ms)
              ? setTimeout(resolve, ms)
              : undefined
        init?.signal?.addEventListener('abort', () => {
          clearTimeout(timer)
          reject(new DOMException('The operation was aborted.', 'AbortError'))
        })
      })
    return mocked(input, init)
  }
  const restoreXhr = installFakeXhr()
  markSignedIn()
  if (options.signIn) await api.login({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password })
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, ...(options.quietFocus ? { refetchOnWindowFocus: false } : {}) } },
  })
  const entries = typeof scene === 'function' ? scene(fx) : scene
  const router = options.routes
    ? createMemoryRouter(
        [
          {
            element: (
              <>
                <Outlet />
                <LocationProbe />
              </>
            ),
            children: options.routes,
          },
        ],
        { initialEntries: entries, initialIndex: options.index },
      )
    : null
  await act(async () =>
    root.render(
      <QueryClientProvider client={qc}>
        <ThemeProvider>
          <TooltipProvider>
            {router ? (
              <RouterProvider router={router} />
            ) : (
              <MemoryRouter initialEntries={entries} initialIndex={options.index}>
                {ui}
                <LocationProbe />
              </MemoryRouter>
            )}
            <ReverifyHost />
            <NoticeHost />
            <Toaster />
          </TooltipProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    ),
  )
  return {
    host,
    root,
    fx,
    qc,
    requests,
    unmount: async () => {
      await act(async () => root.unmount())
      host.remove()
      document.body.innerHTML = ''
      globalThis.fetch = real
      restoreXhr()
      markSignedIn()
      // The next mount is another tab: it has chosen no space, and typed into no dialog.
      forgetKept()
      forgetSpace(tabSpace())
    },
  }
}

// Waits (with the clock moving) until `check` holds. The budget is time, not a
// number of tries: a try takes as long as the runner needs for 20 ms, so a count
// would give a busy machine less time, not the same. Every wait gets the same five
// seconds; `tries` (20 ms steps) can only ask for more.
export const settle = async (check: () => boolean, what: string, tries = 0) => {
  const until = Date.now() + Math.max(5_000, tries * 20)
  for (;;) {
    if (check()) return
    if (Date.now() >= until) throw new Error(`never happened: ${what}`)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20))
    })
  }
}

// The site's and the organization's switches are answered. A menu that is open takes nothing in (`useWhileClosed`), so what
// they decide is in it only when it is opened after this; without it a test passes or fails by how fast the machine is.
// (They are read in the cache of the organization the page is in, where there is one.)
export const featuresAnswered = async (qc: QueryClient, active = activeTenantClient) => {
  await settle(
    () =>
      (active() ?? qc).getQueriesData({ queryKey: ['settings', 'features'] }).some(([, data]) => data !== undefined),
    'the features',
  )
  // The page hears of what is in the cache a moment later.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0))
  })
}
// The same in the whole app. (Its modules are made anew for every test: the ones it has now, not those of this file.)
export const appFeaturesAnswered = async () => {
  const [{ queryClient }, tenant] = await Promise.all([import('@/App'), import('@/lib/tenantClient')])
  await featuresAnswered(queryClient, tenant.activeTenantClient)
}

// Sets a filter chip (a `FilterChip` named `name`) to the option written `option`: opens its menu, picks, and waits for the
// menu to close. The "all" entry has the chip's own all-label.
export async function chooseChip(name: string, option: string) {
  const trigger = document.querySelector<HTMLElement>(`[data-chip="${name}"] button`)
  if (!trigger) throw new Error(`no chip ${name}`)
  await click(trigger)
  await settle(() => document.querySelector('[role="menuitemradio"]') !== null, `the menu of the ${name} chip`)
  const item = [...document.querySelectorAll('[role="menuitemradio"]')].find((i) => i.textContent === option)
  await click(item)
  await settle(() => document.querySelector('[role="menuitemradio"]') === null, `the ${name} menu closing`)
}

// Clicks with a mouse, with the events a browser sends. Its pointerdown says it
// came from a mouse: a menu opens on the press and leaves the click alone only
// when it knows that, and otherwise opened once on the click and again on the
// press's animation frame, after an Escape in between had closed it.
export const click = (el: Element | null | undefined) => {
  if (!el) throw new Error('nothing to click')
  return act(async () => {
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', isPrimary: true }))
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    ;(el as HTMLElement).click()
  })
}

// Opens a submenu with the arrow key: jsdom has no pointer that rests on its entry.
// The rows of a settings page that keep their controls behind a press (SettingsLine), opened.
export async function openLines(root: ParentNode = document) {
  for (const row of root.querySelectorAll<HTMLElement>('[data-spot-opens][aria-expanded="false"]')) await click(row)
}

// Opens a settings row (SettingsLine) and presses the button written `item` among its controls.
export async function pickInLine(row: Element | null | undefined, item: string) {
  if (!row) throw new Error('no row')
  await openLines(row)
  const find = () =>
    [...row.querySelectorAll<HTMLElement>('button:not([data-slot="help-popover"])')].find(
      (b) => b.textContent?.trim() === item,
    )
  await settle(() => find() !== undefined, `"${item}" in the row`)
  await click(find())
}

// The first value of the profile; pressing any of them opens the dialog that edits them.
export const profileRow = () => document.querySelector<HTMLElement>('[data-slot="profile-values"] button')

export const openSubmenu = (el: Element | null | undefined) => {
  if (!el) throw new Error('nothing to open')
  return act(async () => {
    ;(el as HTMLElement).focus()
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  })
}

// Types into a controlled input the way a person would.
export const type = (input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    const proto =
      input instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : input instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype
          : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })

export const press = (el: Element | Document, key: string, init: KeyboardEventInit = {}) =>
  act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }))
  })

// An administrator reads a space they are not a member of only in an audited view: this answers the gate that asks why.
export async function startView(reason = '检查一个举报') {
  await settle(() => document.querySelector('[data-slot="view-form"] textarea') !== null, 'the form that asks why')
  await type(document.querySelector<HTMLTextAreaElement>('[data-slot="view-form"] textarea')!, reason)
  await click(document.querySelector<HTMLElement>('[data-slot="view-form"] button[type="submit"]'))
}

export const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`)
export const byText = (selector: string, text: string) =>
  [...document.querySelectorAll<HTMLElement>(selector)].find((e) => e.textContent?.trim() === text) ?? null

// Opens a tenant's own page from the Tenants list (the link named after it), and one of its tabs (by the tab's label).
export async function openTenantPage(openLabel: string, tabLabel?: string) {
  await settle(() => byLabel(openLabel) !== null, 'the list')
  await click(byLabel(openLabel))
  if (tabLabel === undefined) return
  const tab = () =>
    [...document.querySelectorAll<HTMLElement>('nav[aria-label] a')].find((a) => a.textContent?.trim() === tabLabel)
  await settle(() => tab() !== undefined, `the ${tabLabel} tab`)
  await click(tab())
}

// Makes the screen a phone (under 640px) for a test; returns what puts the browser's own back.
export function asPhone(): () => void {
  const real = window.matchMedia
  window.matchMedia = ((query: string) => ({
    matches: query.includes('max-width: 639px'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    onchange: null,
  })) as typeof window.matchMedia
  return () => {
    window.matchMedia = real
  }
}

// The words of the actions in a row's "⋯" menu (opens it, reads it, and closes it with Escape).
export async function menuOf(row: Element | null | undefined): Promise<string[]> {
  const trigger = row?.querySelector<HTMLElement>('button[aria-haspopup="menu"]:not([data-slot="role-menu"])')
  if (!trigger) throw new Error('no menu in the row')
  await click(trigger)
  await settle(() => document.querySelector('[role="menuitem"]') !== null, 'the row menu')
  const words = [...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent ?? '')
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  await settle(() => document.querySelector('[role="menuitem"]') === null, 'the menu closing')
  return words
}

// The words that open the choices of a role (components/people/RoleMenu); `label` is whose role it is.
export const roleMenu = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll<HTMLElement>('[data-slot="role-menu"]')].find((b) =>
    b.getAttribute('aria-label')?.startsWith(label),
  )

// Opens it and picks the role written `role`.
export async function pickRole(label: string, role: string) {
  await click(roleMenu(label))
  const items = () => [...document.querySelectorAll('[role="menuitemradio"]')]
  await settle(() => items().length > 0, 'the roles')
  const el = items().find((i) => i.textContent?.trim() === role)
  if (!el) throw new Error(`no "${role}" among the roles`)
  await click(el)
}

// Opens the role field of a form (people/RoleField) and picks the role whose words begin with `role`.
export async function chooseRole(field: Element | null | undefined, role: string) {
  await click(field)
  const items = () => [...document.querySelectorAll('[role="menuitemradio"]')]
  await settle(() => items().length > 0, 'the roles')
  const el = items().find((i) => i.textContent?.startsWith(role))
  if (!el) throw new Error(`no "${role}" among the roles`)
  await click(el)
}

// Opens a row's "⋯" menu and picks the action written `item`.
export async function pickFromMenu(row: Element | null | undefined, item: string) {
  const trigger = row?.querySelector<HTMLElement>('button[aria-haspopup="menu"]:not([data-slot="role-menu"])')
  if (!trigger) throw new Error('no menu in the row')
  await click(trigger)
  await settle(() => document.querySelector('[role="menuitem"]') !== null, 'the row menu')
  const el = [...document.querySelectorAll('[role="menuitem"]')].find((i) => i.textContent?.trim() === item)
  if (!el) throw new Error(`no "${item}" in the menu`)
  await click(el)
}

// Presses the "?" in a part of the page and gives the words it opens.
export async function openHelp(root: Element): Promise<string> {
  await click(root.querySelector<HTMLElement>('[data-slot="help-popover"]'))
  await settle(() => document.querySelector('[data-slot="popover-content"]') !== null, 'the help')
  return document.querySelector('[data-slot="popover-content"]')!.textContent ?? ''
}
