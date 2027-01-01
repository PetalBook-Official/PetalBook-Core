// @vitest-environment jsdom
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import type { FixtureData } from '@/api/fixtures/data/model'
import type { GuestTextsOfSpace } from '@/api/types'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import { tgu } from '@/i18n/guests'
import { formatBytes } from '@/lib/bytes'
import { longDate } from '@/lib/time'
import { byLabel, byText, click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { AdminGate } from './AdminGate'
import { GuestTextsPanel } from './GuestTextsPanel'
import { navFor } from './adminNav'

// How much guests' texts each space holds, against scripted answers of the server.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
let restore: (() => void) | undefined
afterEach(async () => {
  await m?.unmount()
  restore?.()
  m = restore = undefined
  toast.dismiss()
})

const HELD = '/api/admin/guests/held'
const oldest = '2026-12-20T10:00:00Z'
const item = (space: string, over: Partial<GuestTextsOfSpace> = {}): GuestTextsOfSpace => ({
  space,
  count: 3,
  bytes: 2048,
  oldest,
  ...over,
})
const AT = '2027-01-01T08:00:00.123Z'
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-slot="guest-texts-row"]')]
const buttons = () => rows().flatMap((r) => [...r.querySelectorAll('button')])
const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
const confirm = () => [...dialog()!.querySelectorAll('button')].find((b) => b.textContent?.trim() === tgu.admin.clear)!

// The list is held back until its answer is scripted.
async function start(data?: (d: FixtureData) => void) {
  let scripted = () => {}
  const gate = new Promise<void>((r) => (scripted = r))
  m = await mount(<GuestTextsPanel />, {
    signIn: true,
    fixtures: { mode: 'accounts', data },
    delay: (method, url) => (method === 'GET' && url === HELD ? gate : 0),
  })
  return scripted
}
const answered = () => settle(() => document.querySelector('[data-slot="guest-texts"]') !== null, 'the answer', 750)

async function open(items: GuestTextsOfSpace[], full = false, data?: (d: FixtureData) => void) {
  const scripted = await start(data)
  m!.fx.reply('GET', HELD, { items, full, at: AT })
  scripted()
  await answered()
}
const firstSpace = () => m!.fx.data.spaces[0]!.info

describe("guests' texts for the site's administrators", () => {
  it('lists each space with its amounts and why it is paused, and never what is said', async () => {
    const scripted = await start()
    const { id, name } = firstSpace()
    m!.fx.reply('GET', HELD, {
      items: [{ ...item(id, { paused: 'space' }), text: 'secret words' }, item('GONE', { count: 1, paused: 'held' })],
      full: false,
    })
    scripted()
    await settle(() => rows()[0]?.textContent?.includes(name) === true, 'the name')
    for (const part of [tgu.texts.count(3), formatBytes(2048), tgu.texts.oldest(longDate(oldest)), tgu.admin.spaceFull])
      expect(rows()[0]!.textContent).toContain(part)
    // A space that is gone keeps its id.
    expect(rows()[1]!.textContent).toContain('GONE')
    expect(rows()[1]!.textContent).toContain(tgu.admin.pageFull)
    expect(document.body.textContent).not.toContain('secret words')
    expect(document.querySelector('[data-slot="guest-texts-full"]')).toBeNull()
  })

  it('asks before clearing, then sends the space and when the list was read', async () => {
    await open([item('S1')])
    const said = vi.spyOn(toast, 'success')
    m!.fx.reply('DELETE', HELD, { deleted: 3 })
    await click(byLabel(tgu.admin.clearNamed('S1')) as HTMLElement)
    await settle(() => dialog() !== null, 'the question')
    expect(dialog()!.textContent).toContain(tgu.admin.clearTitle('S1'))
    expect(dialog()!.textContent).toContain(tgu.admin.clearText(3))
    expect(m!.requests.some((r) => r.method === 'DELETE')).toBe(false)
    await click(confirm())
    await settle(() => said.mock.calls.length > 0, 'told')
    const sent = new URL(m!.requests.find((r) => r.method === 'DELETE')!.url, 'http://x')
    expect(sent.searchParams.get('space')).toBe('S1')
    // By the server's clock, whatever this device's says.
    expect(sent.searchParams.get('until')).toBe(AT)
    expect(said.mock.calls[0]![0]).toBe(tgu.admin.cleared(3))
    said.mockRestore()
  })

  it('has no button for who may not delete for good', async () => {
    await open([item('S1')], false, (d) => {
      const me = d.auth.users[0]!
      me.permissions = (me.permissions ?? []).filter((k) => k !== 'site.recycle.purge')
    })
    expect(rows()).toHaveLength(1)
    expect(buttons()).toHaveLength(0)
  })

  it('says that there are none', async () => {
    await open([])
    expect(document.body.textContent).toContain(tgu.admin.none)
  })

  it('says that the list could not be read, with a way to try again', async () => {
    const scripted = await start()
    m!.fx.fail('GET', HELD, 400, { code: 'invalid' })
    scripted()
    await settle(() => document.body.textContent!.includes(tgu.admin.loadFailed), 'the failure', 750)
    m!.fx.clear()
    m!.fx.reply('GET', HELD, { items: [], full: false })
    await click(byText('button', t.list.retry) as HTMLElement)
    await answered()
  })

  it('says that the whole site is full', async () => {
    await open([item('S1')], true)
    const notice = document.querySelector('[data-slot="guest-texts-full"]')!
    expect(notice.getAttribute('role')).toBe('status')
    expect(notice.textContent).toBe(tgu.admin.full)
  })

  it("is a tab of the site's spaces alone", () => {
    const tab = (site: boolean) =>
      navFor(site)
        .find((s) => s.key === 'spaces')!
        .tabs.find((t) => t.key === 'guests')
    expect(tab(true)).toMatchObject({ label: tgu.admin.tab, needs: 'site.storage.manage' })
    expect(tab(false)).toBeUndefined()
  })
})

describe('the page in the console', () => {
  // `held` undefined: the server says that there can be none. `wait`: the list is answered after that.
  async function console(path: string, held?: GuestTextsOfSpace[], wait?: Promise<void>) {
    const asked: string[] = []
    m = await mount(
      <SidebarProvider>
        <Routes>
          <Route path="/admin/*" element={<AdminGate />} />
        </Routes>
      </SidebarProvider>,
      {
        signIn: true,
        fixtures: { mode: 'accounts' },
        entries: () => {
          const inner = globalThis.fetch
          restore = () => void (globalThis.fetch = inner)
          globalThis.fetch = async (input, init) => {
            const url = String(input instanceof Request ? input.url : input)
            if (url.endsWith(HELD)) {
              asked.push(url)
              await wait
              return json({ items: held, full: false, at: AT })
            }
            const answer = await inner(input, init)
            return held && url.endsWith('/api/meta') ? json({ ...(await answer.json()), guests: true }) : answer
          }
          return [path]
        },
      },
    )
    await settle(() => document.querySelector('a[href="/admin/spaces/deleted"]') !== null, 'the tabs')
    return asked
  }
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', 'petalbook-api': '1' } })
  const tab = () => document.querySelector('a[href="/admin/spaces/guests"]')
  const leave = async () => {
    await m!.unmount()
    m = undefined
    restore!()
  }

  it('is listed while a space holds any, and at once the next time', async () => {
    await console('/admin/spaces', [item('S1')])
    await settle(() => tab() !== null, 'the tab')
    await leave()
    await console('/admin/spaces', [item('S1')], new Promise(() => {}))
    expect(tab()).not.toBeNull()
  })

  it('is not listed while there are none, nor before that is known', async () => {
    const asked = await console('/admin/spaces', [])
    await settle(() => asked.length > 0, 'the question')
    await act(async () => void (await new Promise((r) => setTimeout(r, 100))))
    expect(tab()).toBeNull()
    await leave()
    await console('/admin/spaces', [item('S1')], new Promise(() => {}))
    expect(tab()).toBeNull()
    await leave()
    // Nothing is asked of a server that has never had any.
    expect(await console('/admin/spaces')).toEqual([])
    expect(tab()).toBeNull()
  })

  it('stays at its own address when there are none', async () => {
    await console('/admin/spaces/guests', [])
    await settle(() => document.querySelector('[data-slot="guest-texts-none"]') !== null, 'the page')
    expect(tab()).not.toBeNull()
  })
})
