// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { sentAnnouncement, type AnnouncementRec } from '@/api/fixtures/data/announcements'
import { keys } from '@/api/hooks'
import { NotificationBell } from '@/components/notifications/NotificationBell'
import { tan } from '@/i18n/announcements'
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

const important = () => sentAnnouncement('an_01A', 'important', ['周六维护', '暂停两小时。'], ['Maintenance', 'Two hours.'])
const critical = () => sentAnnouncement('an_01B', 'critical', ['请更新设备', '请尽快更新。'], ['Update', 'Soon.'])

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
  it('shows the first of those that run, critical first, with its place among them', async () => {
    await open([important(), critical()])
    await settle(() => bar() !== null, 'the bar')
    expect(bar()!.textContent).toContain('请更新设备')
    expect(bar()!.textContent).toContain('1/2')
    expect(document.documentElement.hasAttribute('data-announcing')).toBe(true)
  })

  it('never comes while a field has the focus, and comes when the focus leaves it', async () => {
    await open([])
    await act(() => field().focus())
    m!.fx.data.announcements.push(important())
    await refresh()
    await settle(() => (m!.qc.getQueryData<unknown[]>(keys.bars)?.length ?? 0) === 1, 'the new bar')
    expect(bar()).toBeNull()
    await act(() => field().blur())
    await settle(() => bar() !== null, 'the bar')
  })

  it('never goes by itself while a field has the focus', async () => {
    await open([important()])
    await settle(() => bar() !== null, 'the bar')
    await act(() => field().focus())
    m!.fx.data.announcements[0]!.state = 'withdrawn'
    await refresh()
    await settle(() => m!.qc.getQueryData<unknown[]>(keys.bars)?.length === 0, 'withdrawn')
    expect(bar()).not.toBeNull()
    await act(() => field().blur())
    await settle(() => bar() === null, 'the bar gone')
  })

  it('closes by the person at once, tells the server, and stays closed on another device', async () => {
    await open([important(), critical()])
    await settle(() => bar() !== null, 'the bar')
    await click(bar()!.querySelector('[data-slot="announcement-got-it"]'))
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

  it('opens the text on "View", with "Got it" for a critical one, which closes the bar', async () => {
    await open([critical()])
    await settle(() => bar() !== null, 'the bar')
    await click(bar()!.querySelector('[data-slot="announcement-view"]'))
    const dialog = () => document.querySelector<HTMLElement>('[data-slot="announcement-text"]')
    await settle(() => dialog()?.textContent?.includes('请尽快更新') ?? false, 'the text')
    await click(document.querySelector('[data-slot="announcement-dialog-got-it"]'))
    await settle(() => bar() === null && dialog() === null, 'closed')
  })
})
