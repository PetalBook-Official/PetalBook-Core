// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect, useLayoutEffect } from 'react'
import { useLocation, useNavigate, type NavigateFunction } from 'react-router'
import { lang, t } from '@/i18n'
import { languageName } from '@/i18n/languages'
import { ts } from '@/i18n/signin'
import { DEMO_ADMIN } from '@/api/fixtures/data/people'
import { addSpaces } from '@/api/fixtures/data/scenes'
import { AppPages } from '@/components/layout/AppPages'
import { slideNow } from '@/components/ui/slide'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import {
  byText,
  click,
  installDomShims,
  locationText,
  mount,
  press,
  settle,
  type,
  type FxMounted,
} from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// The settings in a window narrower than 768 px: a list, and each row opens a page over it.

let width = 375
const watching = new Set<() => void>()
const setWidth = (px: number) =>
  act(async () => {
    width = px
    watching.forEach((f) => f())
  })
const realMedia = window.matchMedia

let navigate: NavigateFunction
// How each step comes, as what tells an app of it finds it (lib/navPlaces, which is after the pages too).
let told: (string | undefined)[] = []
function After() {
  const { key } = useLocation()
  useLayoutEffect(() => void told.push(slideNow()?.how), [key])
  return null
}
function Hand() {
  const go = useNavigate()
  useEffect(() => void (navigate = go), [go])
  return null
}
const routes = (
  <>
    <Hand />
    <AppPages routes={[{ path: '*', element: <div>elsewhere</div> }]} dialog={<SettingsRoute />} />
    <After />
  </>
)

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  width = 375
  window.matchMedia = ((query: string) => {
    const max = /max-width: (\d+)px/.exec(query)
    return {
      get matches() {
        return max ? width <= Number(max[1]) : false
      },
      media: query,
      addEventListener: (_: string, f: () => void) => watching.add(f),
      removeEventListener: (_: string, f: () => void) => watching.delete(f),
    }
  }) as unknown as typeof window.matchMedia
})

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  watching.clear()
  window.matchMedia = realMedia
})

const dialog = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')
const list = () => dialog()?.querySelector<HTMLElement>('[data-slot="settings-list"]') ?? null
const pages = () => [
  ...(dialog()?.querySelectorAll<HTMLElement>('[data-slot="settings-page"]:not([data-motion-ghost])') ?? []),
]
// The one on top.
const page = () => pages().at(-1) ?? null
const row = (id: string) => list()?.querySelector<HTMLElement>(`a[data-section="${id}"]`) ?? null
const back = (of: HTMLElement | null) => of?.querySelector<HTMLElement>('[data-slot="settings-back"]')
const named = () => {
  const id = dialog()?.getAttribute('aria-labelledby')
  return id ? document.getElementById(id)?.textContent : null
}
const from = (to = '/me') => ({ from: to })

// Where it opens.
const locationTo = (entries: Parameters<typeof mount>[1]['entries']) =>
  Array.isArray(entries) ? entries.at(-1) : undefined

const spaceFold = () => dialog()?.querySelector<HTMLElement>('[data-slot="space-fold"]') ?? null
async function open(
  entries: Parameters<typeof mount>[1]['entries'] = ['/settings'],
  more: object = {},
  delay?: Parameters<typeof mount>[1]['delay'],
) {
  m = await mount(routes, { entries, signIn: true, delay, fixtures: { mode: 'accounts', ...more } })
  if (locationTo(entries) === '/me') return
  await settle(() => row('general') !== null || spaceFold() !== null || width >= 768, 'the settings')
  // The space's sections are one row until it is opened.
  if (spaceFold()?.getAttribute('aria-expanded') === 'false') await click(spaceFold())
}

describe('the list of the settings', () => {
  it('is what /settings shows, in its groups, with the person on top', async () => {
    await open()
    expect(locationText()).toBe('/settings')
    expect(page()).toBeNull()
    expect(named()).toBe(t.settingsUi.title)
    const person = row('profile')!
    expect(person.textContent).toContain(DEMO_ADMIN.email)
    expect(person.getAttribute('aria-label')).toContain(t.settingsUi.sections.profile)
    const groups = [...list()!.querySelectorAll('[role="group"]')]
    expect(document.getElementById(groups[0]!.getAttribute('aria-labelledby')!)!.textContent).toBe(
      t.settingsUi.groups.account,
    )
    expect(groups[1]!.getAttribute('aria-label')).toBe(t.settingsUi.groups.space)
    expect(spaceFold()!.textContent).toContain(t.remote.spaceSettings)
    await settle(() => row('publishing') !== null, 'all the rows')
    expect(row('members')!.textContent).toBe(t.settingsUi.sections.members)
    // The language in use, at the end of its row.
    expect(row('preferences')!.textContent).toBe(t.settingsUi.sections.preferences + languageName(lang))
  })

  it('keeps the space’s sections in one row until it is opened, and folds them away again', async () => {
    await open()
    expect(row('members')).not.toBeNull()
    await click(spaceFold())
    await settle(() => row('members') === null, 'the sections are folded away')
    expect(spaceFold()!.getAttribute('aria-expanded')).toBe('false')
    expect(row('security')).not.toBeNull()
  })

  it('ends with the way out of the account', async () => {
    await open()
    const all = [...list()!.querySelectorAll<HTMLElement>('nav a, nav button')]
    expect(all.at(-1)!.dataset.slot).toBe('sign-out')
    expect(all.at(-1)!.textContent).toBe(t.userMenu.signOut)
    await click(all.at(-1)!)
    await settle(() => m!.requests.some((r) => r.method === 'POST' && r.url.endsWith('/logout')), 'the session ended')
  })

  it('has its rows before the account has answered: a slide begins with them', async () => {
    await open(['/settings'], {}, (_, url) => (url === '/api/account' ? Infinity : 0))
    expect(m!.requests.some((r) => r.url === '/api/account')).toBe(true)
    expect(row('profile')!.textContent).toContain(DEMO_ADMIN.email)
    expect(row('security')).not.toBeNull()
  })

  it('is not there in a wide window, where /settings is its first page', async () => {
    width = 768
    await open()
    await settle(() => locationText() === '/settings/profile', 'the first page')
    expect(list()).toBeNull()
    expect(back(dialog())).toBeNull()
    expect(dialog()!.querySelector('[data-slot="settings-close"]')).not.toBeNull()
  })
})

describe('a page of the settings in a narrow window', () => {
  it('opens over the list, under its own name and nothing else', async () => {
    await open()
    await click(row('members'))
    expect(locationText()).toMatch(/^\/settings\/members\?space=/)
    expect(named()).toBe(t.settingsUi.sections.members)
    expect(document.activeElement?.textContent).toBe(t.settingsUi.sections.members)
    // The list is still there under it, out of reach.
    expect(list()!.hasAttribute('inert')).toBe(true)
    expect(page()!.querySelector('nav')).toBeNull()
    await settle(() => page()!.querySelector('section') !== null, 'the members')
    const names = [...page()!.querySelectorAll('h1, h2, h3')].map((h) => h.textContent)
    expect(names.filter((n) => n === t.settingsUi.sections.members)).toHaveLength(1)
    // Under it only how many, in words.
    const section = page()!.querySelector('section')!
    expect(section.getAttribute('aria-label')).toBe(t.settingsUi.sections.members)
    expect(section.querySelector('p')!.textContent).toMatch(/^\d+ 人$/)
  })

  it('leads back to the list where it was, with the row marked for a moment and in focus', async () => {
    await open(['/me', { pathname: '/settings', state: from() }])
    const scroller = list()!.querySelector<HTMLElement>('[data-slot="settings-scroll"]')!
    scroller.scrollTop = 120
    await click(row('members'))
    await click(back(page()))
    await settle(() => locationText() === '/settings', 'the list')
    expect(page()).toBeNull()
    expect(list()!.hasAttribute('inert')).toBe(false)
    expect(list()!.querySelector('[data-slot="settings-scroll"]')).toBe(scroller)
    expect(scroller.scrollTop).toBe(120)
    expect(named()).toBe(t.settingsUi.title)
    expect(document.activeElement).toBe(row('members'))
    expect(row('members')!.hasAttribute('data-marked')).toBe(true)
    await settle(() => !row('members')!.hasAttribute('data-marked'), 'the mark gone')
    // One step was added, and it was taken back.
    await click(back(list()))
    await settle(() => locationText() === '/me', 'closed')
  })

  it('opened by a link leads back to the list too, and from there to where the person was', async () => {
    await open(['/me', { pathname: '/settings/sync', search: '?space=01FMANY002', state: from() }], {
      data: (d: Parameters<typeof addSpaces>[0]) => addSpaces(d, 2),
    })
    expect(page()).not.toBeNull()
    await click(back(page()))
    await settle(() => locationText() === '/settings', 'the list')
    expect(document.activeElement).toBe(row('sync'))
    // Still the space the link named.
    expect(row('sync')!.getAttribute('href')).toBe('/settings/sync?space=01FMANY002')
    await click(back(list()))
    await settle(() => locationText() === '/me', 'closed')
  })

  it('opened by its address is that page from the start, also before the spaces are read', async () => {
    let answer = () => {}
    const held = new Promise<void>((resolve) => (answer = resolve))
    m = await mount(routes, {
      entries: ['/settings/members?space=default'],
      signIn: true,
      fixtures: { mode: 'accounts' },
      delay: (_method, url) => (url.startsWith('/api/spaces') ? held : 0),
    })
    await settle(() => page() !== null, 'the page')
    expect(named()).toBe(t.settingsUi.sections.members)
    await act(async () => answer())
    await settle(() => page()?.querySelector('section') != null, 'the members')
    expect(locationText()).toBe('/settings/members?space=default')
  })

  it('a page that does not exist is the list; a sign-in link that failed is still said on its page', async () => {
    await open(['/settings/nothing'])
    await settle(() => locationText() === '/settings', 'the list')
    await act(async () => void navigate('/settings?sso_error=denied'))
    await settle(() => locationText().startsWith('/settings/security'), 'security')
    expect(page()).not.toBeNull()
  })
})

// The button of Security that opens the page below it, and that page.
const adds = () => byText('[data-slot="settings-page"]:not([data-motion-ghost]) button', ts.methods.addTitle)
async function openAdd() {
  await settle(() => adds() != null, 'Security')
  await click(adds())
  await settle(() => locationText() === '/settings/security/add', 'the page below it')
}

describe('a page below a section in a narrow window', () => {
  it('comes over the section, which stays as it was, and back leads there, then to the list, then out', async () => {
    await open(['/me', { pathname: '/settings', state: from() }])
    await click(row('security'))
    const security = page()!
    const scroller = security.querySelector<HTMLElement>('[data-slot="settings-scroll"]')!
    scroller.scrollTop = 80
    await settle(() => adds() != null, 'its button')
    const focus = vi.spyOn(adds()!, 'focus')
    const scrolls = vi.fn()
    adds()!.scrollIntoView = scrolls
    await openAdd()
    // (A button half under the bar is not scrolled out of there by being pressed, nor by being come back to.)
    expect(scrolls).not.toHaveBeenCalled()
    expect(pages()).toHaveLength(2)
    expect(security.hasAttribute('inert')).toBe(true)
    expect(named()).toBe(ts.methods.addTitle)
    expect(document.activeElement?.textContent).toBe(ts.methods.addTitle)
    expect(page()!.contains(document.activeElement)).toBe(true)
    // Its name is in the bar and nowhere else.
    expect([...page()!.querySelectorAll('h1, h2, h3')].map((h) => h.textContent)).toEqual([ts.methods.addTitle])
    await click(back(page()))
    await settle(() => locationText() === '/settings/security', 'Security')
    expect(pages()).toEqual([security])
    expect(security.hasAttribute('inert')).toBe(false)
    expect(security.querySelector('[data-slot="settings-scroll"]')).toBe(scroller)
    expect(scroller.scrollTop).toBe(80)
    expect(document.activeElement).toBe(adds())
    expect(scrolls).not.toHaveBeenCalled()
    expect(focus.mock.calls.length).toBeGreaterThan(1)
    for (const [how] of focus.mock.calls) expect(how).toEqual({ preventScroll: true })
    expect(named()).toBe(t.settingsUi.sections.security)
    await click(back(page()))
    await settle(() => locationText() === '/settings', 'the list')
    expect(document.activeElement).toBe(row('security'))
    await click(back(list()))
    await settle(() => locationText() === '/me', 'closed')
  })

  it('Escape closes it alone, and the step back of the browser does as well', async () => {
    await open(['/me', { pathname: '/settings', state: from() }])
    await click(row('security'))
    await openAdd()
    await press(page()!, 'Escape')
    await settle(() => locationText() === '/settings/security', 'Security')
    await openAdd()
    await act(async () => void navigate(-1))
    expect(locationText()).toBe('/settings/security')
    expect(pages()).toHaveLength(1)
  })

  it('opened by a link, back puts the section in its place, and the list after that', async () => {
    await open(['/me', { pathname: '/settings/security/add', state: from() }])
    expect(named()).toBe(ts.methods.addTitle)
    await click(back(page()))
    await settle(() => locationText() === '/settings/security', 'Security')
    await click(back(page()))
    await settle(() => locationText() === '/settings', 'the list')
    await click(back(list()))
    await settle(() => locationText() === '/me', 'closed')
  })

  it('in a window that got wide, Close leaves the settings, whatever is under it', async () => {
    await open(['/me', { pathname: '/settings', state: from() }])
    await click(row('security'))
    await openAdd()
    await setWidth(1024)
    await click(dialog()!.querySelector('[data-slot="settings-close"]'))
    await settle(() => locationText() === '/me', 'closed')
  })

  it('a section chosen in its place in a wide window leads to the list when it is narrow again', async () => {
    await open(['/me', { pathname: '/settings', state: from() }])
    await click(row('security'))
    await openAdd()
    await setWidth(1024)
    await click(
      [...dialog()!.querySelectorAll('nav a')].find((a) => a.textContent === t.settingsUi.sections.preferences),
    )
    await setWidth(375)
    await click(back(page()))
    await settle(() => locationText() === '/settings', 'the list')
    await click(back(list()))
    await settle(() => locationText() === '/me', 'closed')
  })
})

describe('across 768 px', () => {
  const field = () => page()!.querySelector<HTMLInputElement>('input')!
  it('the page stays, with what was typed', async () => {
    await open(['/me', { pathname: '/settings', state: from() }])
    await click(row('general'))
    await settle(() => !!page()?.querySelector('input'), 'the name')
    const input = field()
    await type(input, 'Half a na')
    await setWidth(1024)
    expect(list()).toBeNull()
    expect(field()).toBe(input)
    expect(input.value).toBe('Half a na')
    await setWidth(375)
    expect(field()).toBe(input)
    expect(input.value).toBe('Half a na')
    expect(list()).not.toBeNull()
  })

  it('what goes under the bar fades, in the list and in a page', async () => {
    await open()
    const scrolls = async (box: Element) => {
      const bar = box.querySelector('header')!
      expect(bar.hasAttribute('data-scrolled')).toBe(false)
      const scroller = box.querySelector('[data-slot="settings-scroll"]')!
      scroller.scrollTop = 40
      await act(async () => void scroller.dispatchEvent(new Event('scroll')))
      expect(bar.hasAttribute('data-scrolled')).toBe(true)
    }
    await scrolls(list()!)
    await click(row('security'))
    await scrolls(page()!)
  })

  it('the close button of the wide window leaves the settings, not only the page', async () => {
    await open(['/me', { pathname: '/settings', state: from() }])
    await click(row('general'))
    await setWidth(1024)
    await click(dialog()!.querySelector('[data-slot="settings-close"]'))
    await settle(() => locationText() === '/me', 'closed')
  })
})

describe('the way a page comes and goes', () => {
  let played: { el: Element; frames: Keyframe[] }[] = []
  beforeEach(() => {
    exitGhostSwitch.off = false
    played = []
    // (A step the app asked for is over with the event of it, which this router does not send.)
    window.dispatchEvent(new PopStateEvent('popstate'))
    Object.assign(Element.prototype, {
      animate(this: Element, frames: Keyframe[]) {
        played.push({ el: this, frames })
        return { finished: new Promise(() => {}), cancel() {}, effect: null }
      },
    })
  })
  afterEach(() => {
    exitGhostSwitch.off = true
    delete (Element.prototype as { animate?: unknown }).animate
    window.history.replaceState(null, '')
    vi.unstubAllGlobals()
  })
  const slides = () => played.filter((p) => p.frames.some((f) => String(f.transform).includes('100%')))
  const swipe = (drawn: boolean | undefined) => {
    const e = new PopStateEvent('popstate')
    if (drawn !== undefined) Object.defineProperty(e, 'hasUAVisualTransition', { value: drawn })
    window.dispatchEvent(e)
  }

  it('has one shade over the page it leaves, in the time of the slide, and no dimming of a dialog besides', async () => {
    // (The browser's entries, which this router does not write.)
    const at = (idx: number) => window.history.replaceState({ idx }, '')
    at(0)
    await open(['/me'])
    at(1)
    told = []
    await act(async () => void navigate('/settings', { state: from() }))
    await settle(() => dialog() !== null, 'the settings')
    // An app is told of a page that slides, in the same commit.
    expect(told).toEqual(['open'])
    const ground = document.querySelector('[data-slot="dialog-overlay"]')!
    expect(ground.classList).toContain('max-md:hidden')
    // (Not what fades in once it is read, which a quick machine has in the same moment.)
    const shades = () => played.filter((p) => p.frames.some((f) => f.opacity === 0.1))
    expect(shades()).toHaveLength(1)
    expect(shades()[0]!.frames).toEqual([{ opacity: 0 }, { opacity: 0.1 }])
    // Under the settings, over the page.
    expect(shades()[0]!.el.nextElementSibling).toBe(dialog())
    expect(slides().map((s) => s.el)).toEqual([dialog()])
    at(0)
    await click(back(dialog()))
    await settle(() => locationText() === '/me', 'closed')
    expect(told).toEqual(['open', 'back'])
    expect(shades()).toHaveLength(2)
    expect(shades()[1]!.frames).toEqual([{ opacity: 0.1 }, { opacity: 0 }])
    expect(shades()[1]!.el.nextElementSibling).toBe(slides()[1]!.el)
  })

  it('from the right over the list, usable at once, and back the other way as a copy', async () => {
    await open()
    expect(slides()).toHaveLength(0)
    await click(row('security'))
    expect(slides()).toHaveLength(1)
    expect(slides()[0]!.el).toBe(page())
    expect(slides()[0]!.frames[0]!.transform).toBe('translateX(100%)')
    await click(back(page()))
    await settle(() => locationText() === '/settings', 'the list')
    expect(slides()).toHaveLength(2)
    const ghost = slides()[1]!.el
    expect(ghost.hasAttribute('data-motion-ghost')).toBe(true)
    expect(ghost.hasAttribute('inert')).toBe(true)
    expect(slides()[1]!.frames.at(-1)!.transform).toBe('translateX(100%)')
    // Another page opened at once: nothing of the one before is left.
    await click(row('members'))
    expect(ghost.isConnected).toBe(false)
  })

  it('a page below a section slides over it, and back the other way as a copy', async () => {
    await open()
    await click(row('security'))
    await openAdd()
    expect(slides()).toHaveLength(2)
    expect(slides()[1]!.el).toBe(page())
    // Each is a layer of its own: the bar of what is further down never shows over one that moves.
    for (const el of [list()!, ...pages()]) expect(el.classList).toContain('isolate')
    // The section gives way under it, not the list.
    const aside = played.filter((p) => p.frames.some((f) => String(f.transform).includes('-33')))
    expect(aside.at(-1)!.el).toBe(pages()[0])
    await click(back(page()))
    await settle(() => locationText() === '/settings/security', 'Security')
    expect(slides()).toHaveLength(3)
    expect(slides()[2]!.el.hasAttribute('data-motion-ghost')).toBe(true)
    expect(slides()[2]!.el.previousElementSibling?.previousElementSibling).toBe(pages()[0])
    swipe(false)
    // A swipe that the browser has drawn has no motion of its own.
    await openAdd()
    expect(slides()).toHaveLength(4)
    await act(async () => {
      swipe(true)
      void navigate(-1)
    })
    expect(locationText()).toBe('/settings/security')
    expect(slides()).toHaveLength(4)
  })

  it('in a wide window no page slides, there or back', async () => {
    width = 1024
    await open(['/settings/security'])
    await openAdd()
    await click(back(page()))
    await settle(() => locationText() === '/settings/security', 'Security')
    expect(slides()).toHaveLength(0)
  })

  it.each([
    ['the browser has drawn it', true, 1],
    ['the browser does not say', undefined, 1],
    ['the browser says it drew nothing', false, 2],
  ])('a swipe back is not drawn twice: %s', async (_what, drawn, count) => {
    await open()
    await click(row('security'))
    await act(async () => {
      swipe(drawn)
      void navigate(-1)
    })
    expect(locationText()).toBe('/settings')
    expect(slides()).toHaveLength(count)
  })
})
