// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { sentAnnouncement, type AnnouncementRec } from '@/api/fixtures/data/announcements'
import { keys } from '@/api/hooks'
import { NotificationBell } from '@/components/notifications/NotificationBell'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { tan } from '@/i18n/announcements'
import { installFakeShell } from '@/testing/fakeShell'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { Announcements } from './Announcements'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const page = (
  <Routes>
    <Route
      path="*"
      element={
        <>
          <Announcements />
          <NotificationBell />
          <textarea data-testid="field" />
        </>
      }
    />
  </Routes>
)

const warning = () => sentAnnouncement('an_01A', 'warning', ['周六维护', '暂停两小时。'], ['Maintenance', 'Two hours.'])
const urgent = () => sentAnnouncement('an_01B', 'urgent', ['请更新设备', '请尽快更新。'], ['Update', 'Soon.'])

async function open(scene: AnnouncementRec[]) {
  m = await mount(page, {
    signIn: true,
    fixtures: { mode: 'accounts', data: (d) => void d.announcements.push(...scene) },
  })
  await settle(() => m!.qc.getQueryData(keys.bars) !== undefined, 'the bars')
}
const bar = () => document.querySelector<HTMLElement>('[data-slot="announcement-bar"]')
const field = () => document.querySelector<HTMLTextAreaElement>('[data-testid="field"]')!
const act = async (fn: () => void) => {
  const { act: reactAct } = await import('react')
  await reactAct(async () => {
    fn()
    await new Promise((r) => setTimeout(r, 5))
  })
}
const refresh = () => act(() => void m!.qc.invalidateQueries({ queryKey: keys.unread }))

describe('the announcement bar', () => {
  // An announcement can be shown by the app's version, which the shell may tell after the first answer was asked.
  it('asks again for what is unread once the app knows its version', async () => {
    let tell!: (info: { app: string }) => void
    const info = new Promise<{ app: string }>((done) => (tell = done))
    const shell = installFakeShell({ calls: ['shell.info'], answers: { 'shell.info': info } })
    try {
      await open([])
      const asked = () => m!.requests.filter((r) => r.url === '/api/notifications/unread').map((r) => r.client)
      expect(asked()).toEqual([expect.stringContaining('desktop/unknown ')])
      await act(() => tell({ app: '1.2.0' }))
      await settle(() => asked().length === 2, 'asked again')
      expect(asked()[1]).toContain('desktop/1.2.0 ')
    } finally {
      shell.remove()
    }
  })

  it('drops a first answer that is still on its way when the version comes', async () => {
    let tell!: (info: { app: string }) => void
    const info = new Promise<{ app: string }>((done) => (tell = done))
    const shell = installFakeShell({ calls: ['shell.info'], answers: { 'shell.info': info } })
    let first = true
    try {
      m = await mount(page, {
        signIn: true,
        fixtures: { mode: 'accounts' },
        // The first answer never comes.
        delay: (_, url) => (url === '/api/notifications/unread' && first ? ((first = false), Infinity) : 0),
      })
      const asked = () => m!.requests.filter((r) => r.url === '/api/notifications/unread')
      await settle(() => asked().length === 1, 'asked')
      await act(() => tell({ app: '1.2.0' }))
      await settle(() => m!.qc.getQueryData(keys.bars) !== undefined, 'the bars')
      expect(asked().map((r) => r.signal?.aborted)).toEqual([true, false])
    } finally {
      shell.remove()
    }
  })

  it('shows the first of those that run, urgent first, with its place among them', async () => {
    await open([warning(), urgent()])
    await settle(() => bar() !== null, 'the bar')
    expect(bar()!.textContent).toContain('请更新设备')
    expect(bar()!.textContent).toContain('1/2')
    expect(document.documentElement.hasAttribute('data-announcing')).toBe(true)
  })

  it('never comes while a field has the focus, and comes when the focus leaves it', async () => {
    await open([])
    await act(() => field().focus())
    m!.fx.data.announcements.push(warning())
    await refresh()
    await settle(() => (m!.qc.getQueryData<unknown[]>(keys.bars)?.length ?? 0) === 1, 'the new bar')
    expect(bar()).toBeNull()
    await act(() => field().blur())
    await settle(() => bar() !== null, 'the bar')
  })

  it('never goes by itself while a field has the focus', async () => {
    await open([warning()])
    await settle(() => bar() !== null, 'the bar')
    await act(() => field().focus())
    m!.fx.data.announcements[0]!.state = 'withdrawn'
    await refresh()
    await settle(() => m!.qc.getQueryData<unknown[]>(keys.bars)?.length === 0, 'withdrawn')
    expect(bar()).not.toBeNull()
    await act(() => field().blur())
    await settle(() => bar() === null, 'the bar gone')
  })

  it('makes way for a keyboard on the screen, and comes back when it is gone', async () => {
    await open([warning()])
    await settle(() => bar() !== null, 'the bar')
    await act(() => field().focus())
    await act(() => void document.documentElement.setAttribute('data-keyboard', ''))
    await settle(() => bar() === null, 'the bar gone')
    await act(() => {
      document.documentElement.removeAttribute('data-keyboard')
      field().blur()
    })
    await settle(() => bar() !== null, 'the bar')
  })

  it('closes by the person at once, tells the server, and stays closed on another device', async () => {
    await open([warning(), urgent()])
    await settle(() => bar() !== null, 'the bar')
    expect(bar()!.dataset.level).toBe('urgent')
    await click(bar()!.querySelector(`[aria-label="${tan.bar.close}"]`))
    await settle(() => bar()!.textContent!.includes('周六维护'), 'the next one')
    await click(bar()!.querySelector(`[aria-label="${tan.bar.close}"]`))
    await settle(() => bar() === null, 'no bar')
    expect(m!.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/close')).map((r) => r.url)).toEqual([
      '/api/announcements/an_01B/close',
      '/api/announcements/an_01A/close',
    ])
    // Another device asks anew.
    await m!.unmount()
    const kept = m!.fx.data.announcements
    await open(kept)
    await settle(() => m!.qc.getQueryData<unknown[]>(keys.bars)?.length === 0, 'none')
    expect(bar()).toBeNull()
  })

  it('stands in the notification center with a megaphone, badged when urgent, and opens its text there', async () => {
    await open([urgent()])
    await click(document.querySelector('[data-slot="bell"]'))
    const row = () => document.querySelector<HTMLElement>('[data-slot="bell-panel"] [data-slot="notification"]')
    await settle(() => row() !== null, 'the row')
    expect(row()!.textContent).toContain('请更新设备')
    expect(row()!.querySelector('[data-slot="notification-level"]')!.textContent).toBe(tan.kinds.urgent)
    await click(row())
    await settle(
      () => document.querySelector('[data-slot="announcement-text"]')?.textContent?.includes('请尽快更新') ?? false,
      'the text',
    )
    await settle(() => m!.fx.data.announcements[0]!.read.length === 1, 'read')
  })

  it('opens the text on "View", with "Got it" for a urgent one, which closes the bar', async () => {
    await open([urgent()])
    await settle(() => bar() !== null, 'the bar')
    await click(bar()!.querySelector('[data-slot="announcement-view"]'))
    const dialog = () => document.querySelector<HTMLElement>('[data-slot="announcement-text"]')
    await settle(() => dialog()?.textContent?.includes('请尽快更新') ?? false, 'the text')
    await click(document.querySelector('[data-slot="announcement-dialog-got-it"]'))
    await settle(() => bar() === null && dialog() === null, 'closed')
  })

  const general = (color: 'blue' | 'white') => ({
    ...sentAnnouncement('an_01C', 'general', ['新功能', '可以分组了。'], ['New', 'Grouping.']),
    bar: true,
    barUntil: Date.now() + 86_400_000,
    color,
  })
  const text = () => document.querySelector<HTMLElement>('[data-slot="announcement-text"]')
  const gets = () => m!.requests.filter((r) => r.method === 'GET' && r.url.startsWith('/api/announcements/'))

  it.each(['blue', 'white'] as const)('draws a general one %s, names its level and closes it by X', async (color) => {
    await open([general(color)])
    await settle(() => bar() !== null, 'the bar')
    expect(bar()!.dataset.color).toBe(color)
    expect(bar()!.querySelector('.sr-only')!.textContent).toContain(tan.kinds.general)
    await click(bar()!.querySelector(`[aria-label="${tan.bar.close}"]`))
    await settle(() => bar() === null, 'closed')
  })

  it('reads the text ahead of a shown bar once, without marking it read', async () => {
    await open([urgent()])
    await settle(() => gets().length === 1, 'read ahead')
    await refresh()
    expect(gets().map((r) => r.url)).toEqual(['/api/announcements/an_01B?peek=1'])
    expect(m!.fx.data.announcements[0]!.read).toEqual([])
    await click(bar()!.querySelector('[data-slot="announcement-view"]'))
    expect(text()!.textContent).toContain('请尽快更新')
    await settle(() => m!.fx.data.announcements[0]!.read.length === 1, 'read once opened')
  })

  it('opens with the title the row has, and keeps its text while it leaves', async () => {
    await open([])
    m!.fx.data.announcements.push({ ...urgent(), barUntil: 0 })
    await refresh()
    await click(document.querySelector('[data-slot="bell"]'))
    const row = () => document.querySelector<HTMLElement>('[data-slot="bell-panel"] [data-slot="notification"]')
    await settle(() => row() !== null, 'the row')
    await click(row())
    const title = () => document.querySelector('[data-slot="dialog-title"]')?.textContent
    expect(title()).toBe('请更新设备')
    await settle(() => text()?.textContent?.includes('请尽快更新') ?? false, 'the text')
  })

  it('moves what a wrapper without a box holds, not the wrapper, as the row comes', async () => {
    const moved: Element[] = []
    const { animate, getAnimations, getBoundingClientRect } = Element.prototype
    // The foot stays, and all else is 48 px lower with the row.
    Element.prototype.getBoundingClientRect = function (this: Element) {
      const lower = document.documentElement.hasAttribute('data-announcing') && !this.matches('footer')
      return new DOMRect(0, lower ? 48 : 0, 100, 20)
    }
    Element.prototype.getAnimations = () => []
    Element.prototype.animate = function (this: Element) {
      moved.push(this)
      return { cancel: () => {}, finish: () => {}, onfinish: null } as unknown as Animation
    }
    exitGhostSwitch.off = false
    const inset = document.body.appendChild(document.createElement('main'))
    inset.dataset.slot = 'sidebar-inset'
    inset.innerHTML =
      '<div style="display: contents"><section></section><nav style="position: fixed"></nav></div>' +
      '<footer></footer>'
    try {
      await open([urgent()])
      await settle(() => bar() !== null, 'the bar')
      expect(moved).toContain(inset.querySelector('section'))
      expect(moved).not.toContain(inset.firstElementChild)
      expect(moved).not.toContain(inset.querySelector('nav'))
      expect(moved).not.toContain(inset.querySelector('footer'))
    } finally {
      exitGhostSwitch.off = true
      Object.assign(Element.prototype, { animate, getAnimations, getBoundingClientRect })
      inset.remove()
    }
  })
})
