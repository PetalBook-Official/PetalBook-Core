// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes, useLocation, useNavigate } from 'react-router'
import { ApiError } from '@/api/client'
import { NameDialog } from '@/components/layout/NameDialog'
import { cloudStorage, type CloudScene } from '@/api/fixtures/cloudStorage'
import type { FixtureServer } from '@/api/fixtures/server'
import type { AccountUsage, UsageSpaces } from '@/api/types'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { formatBytes } from '@/lib/bytes'
import { t } from '@/i18n'
import { tds } from '@/i18n/deviceStorage'
import { tu } from '@/i18n/usage'
import SettingsRoute from './SettingsRoute'

// Settings, Storage: what the person's spaces take on the server, as a browser has it, against the fixture server.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const seen = { at: '', back: () => {} }
function At() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  useEffect(() => void Object.assign(seen, { at: pathname + search, back: () => void navigate(-1) }))
  return null
}
const routes = (
  <>
    <At />
    <Routes>
      <Route path="/settings/:section?" element={<SettingsRoute />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
  </>
)
const $ = (sel: string) => document.querySelector<HTMLElement>(sel)
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)]
const page = () => $('[data-slot="storage"][data-part="cloud"]')
const text = () => page()?.textContent ?? ''
const says = () => $('[data-slot="storage-says"]')!
const rows = (within = '[data-slot="storage"]') => all(`${within} [data-space]`)
const dialog = () => $('[data-slot="storage-cloud-space"]')

const usage = (over: Partial<AccountUsage>): AccountUsage => ({
  spaces: { used: 1, limit: 20 },
  bytes: { used: 3000, assets: 0, limit: null },
  pages: { used: 1, limit: null },
  measuredAt: '2026-11-25T10:00:00Z',
  notices: [],
  ...over,
})
interface Start {
  path?: string
  scene?: (fx: FixtureServer) => void
  mode?: 'accounts' | 'single'
}
const open = async ({ path = '/settings/storage', scene, mode = 'accounts' }: Start = {}) => {
  m = await mount(routes, {
    entries: (fx) => {
      scene?.(fx)
      return [path]
    },
    signIn: mode === 'accounts',
    fixtures: { mode },
  })
  if (mode === 'accounts')
    await settle(() => page() !== null && !$('[data-slot="storage-ring"]')!.hasAttribute('data-turning'), 'the page')
}
let said: { usage: AccountUsage; spaces: UsageSpaces }
const play = (scene: CloudScene) => (fx: FixtureServer) => {
  said = cloudStorage(
    scene,
    fx.data.spaces.slice(0, 1).map((s) => s.info),
  )
  fx.reply('GET', '/api/account/usage', said.usage)
  fx.reply('GET', '/api/account/usage/spaces', said.spaces)
}
const reply = (u: Partial<AccountUsage>) => (fx: FixtureServer) => fx.reply('GET', '/api/account/usage', usage(u))

describe('the cloud part of Storage', () => {
  it('is all of the page in a browser, without a choice of parts', async () => {
    await open()
    expect(all('nav a').map((a) => a.textContent)).toContain(t.settingsUi.sections.storage)
    expect($('[role="radiogroup"]')).toBeNull()
    expect(text()).not.toContain(tds.notCounted)
    // One request each: nothing walks files for it.
    for (const url of ['/api/account/usage', '/api/account/usage/spaces'])
      expect(m!.requests.filter((r) => r.url === url)).toHaveLength(1)
  })

  it('is where the address of the former Usage section leads', async () => {
    await open({ path: '/settings/usage' })
    expect(seen.at).toBe('/settings/storage?part=cloud')
  })

  it('says that nothing is measured yet', async () => {
    await open()
    expect($('[data-slot="storage-total"]')).toBeNull()
    expect($('[data-slot="storage-ring"]')!.textContent).toBe(tds.cloud.notMeasured)
    expect($('[data-slot="storage-measured"]')!.textContent).toBe(tds.cloud.measuredNever)
    expect(rows()[0].textContent).toContain(tds.cloud.notMeasured)
  })

  it('has pages, attachments and what is left of the limit in the ring, and the counts apart', async () => {
    await open({ scene: play('limit') })
    const { bytes, spaces } = said.usage
    expect(all('[data-kind]').map((x) => x.dataset.kind)).toEqual(['content', 'cloudAttachments', 'free'])
    expect($('[data-piece="free"]')!.dataset.size).toBe(String(bytes.limit! - bytes.used))
    expect(says().textContent).toBe(tds.cloud.left(formatBytes(bytes.limit! - bytes.used), formatBytes(bytes.limit!)))
    expect($('[data-count="spaces"]')!.textContent).toContain(tds.cloud.count(String(spaces.used), '20'))
    expect($('[data-slot="usage-notices"]')).toBeNull()
  })

  it('has no rest without a limit', async () => {
    await open({ scene: play('none') })
    expect(all('[data-kind]').map((x) => x.dataset.kind)).toEqual(['content', 'cloudAttachments'])
    expect(says().textContent).toBe(tds.cloud.unlimited)
  })

  it('says that a limit is nearly reached from 80 % on', async () => {
    await open({ scene: reply({ bytes: { used: 799, assets: 0, limit: 1000 } }) })
    expect(says().textContent).toBe(tds.cloud.left('201 B', '1000 B'))
    await m!.unmount()
    await open({ scene: reply({ bytes: { used: 800, assets: 0, limit: 1000 } }) })
    expect(says().textContent).toBe(tds.cloud.near('200 B', '1000 B'))
  })

  it('says what is over, and that the spaces are read only', async () => {
    await open({
      scene: reply({
        pages: { used: 3, limit: 2 },
        bytes: { used: 12, assets: 0, limit: 1 },
        notices: [
          { quota: 'pages', scope: 'person', limit: 2, used: 3 },
          { quota: 'bytes', scope: 'tenant', limit: 1, used: 12 },
        ],
      }),
    })
    expect(all('[data-notice]').map((n) => n.dataset.notice)).toEqual(['person-pages', 'tenant-bytes'])
    expect($('[data-notice="person-pages"]')!.textContent).toBe(
      tds.cloud.overPerson(tds.cloud.quota.pages, '3', '2') + tds.cloud.readOnlyPerson,
    )
    expect($('[data-notice="tenant-bytes"]')!.textContent).toContain(tds.cloud.readOnlyOrg)
    expect(says().textContent).toBe(tds.cloud.over('11 B', '1 B'))
    expect($('[data-piece="free"]')).toBeNull()
  })

  it('says that no new space can be made at that limit', async () => {
    await open({ scene: reply({ spaces: { used: 3, limit: 3 } }) })
    expect($('[data-count="spaces"]')!.textContent).toContain(tds.cloud.spacesFull)
  })

  it('has no list with a server that does not say the spaces', async () => {
    await open({
      scene: (fx) => fx.reply('GET', '/api/account/usage/spaces', { error: 'not_found', message: '' }, { status: 404 }),
    })
    await settle(() => m!.requests.some((r) => r.url === '/api/account/usage/spaces'), 'the question')
    expect(rows()).toEqual([])
    expect(text()).not.toContain(tds.cloud.spaces)
    expect($('[role="alert"]')).toBeNull()
  })

  it('has the largest five of 300, and all of them to search in a dialog', async () => {
    await open({ scene: play('many') })
    expect(rows().map((r) => r.dataset.space)).toEqual(said.spaces.items.slice(0, 5).map((x) => x.space))
    await click(all('button').find((b) => b.textContent === tds.viewAll(300)))
    const listed = () => rows('[data-slot="storage-all"]')
    await settle(() => listed().length === 50, 'the first fifty', 750)
    const search = $('[data-slot="storage-all"] input[type="search"]') as HTMLInputElement
    const find = (what: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, what)
        search.dispatchEvent(new Event('input', { bubbles: true }))
      })
    await find('board 299')
    await settle(() => listed().length === 1, 'the one found')
    // It is in a repository of the person's own.
    expect(listed()[0].textContent).toContain(tds.cloud.ownRepository)
    expect(listed()[0].textContent).toContain('0 B')
  }, 60_000)

  it('opens a space with what it is made of, and the ways to it; its settings lead back here', async () => {
    await open({ scene: play('limit') })
    await settle(() => rows().length === 5, 'the spaces')
    await click(rows()[0].querySelector('button')!)
    await settle(() => dialog() !== null, 'its dialog')
    const [first] = said.spaces.items
    expect(all('[data-slot="storage-cloud-space"] [data-part]').map((x) => x.textContent)).toEqual([
      tds.cloud.content + formatBytes(first.bytes! - first.assets),
      tds.localAttachments + formatBytes(first.assets),
      tds.cloud.counts.pages + first.pages,
    ])
    const links = [...dialog()!.querySelectorAll('a')]
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      `/settings/general?space=${first.space}`,
      `/s/${first.space}/`,
    ])
    await click(links[0])
    await settle(() => seen.at.startsWith('/settings/general'), 'its settings')
    await act(async () => seen.back())
    await settle(() => page() !== null, 'the way back')
    expect(seen.at).toBe('/settings/storage')
  })

  it('has no way to a space that the person cannot open', async () => {
    await open({ scene: play('limit') })
    await settle(() => rows().length === 5, 'the spaces')
    await click(rows()[1].querySelector('button')!)
    await settle(() => dialog() !== null, 'its dialog')
    expect(dialog()!.querySelector('a')).toBeNull()
  })

  it('does not exist in single-user mode', async () => {
    await open({ path: '/settings/usage', mode: 'single' })
    await settle(() => seen.at === '/settings/preferences', 'the section they have')
    expect(m!.requests.filter((r) => r.url.startsWith('/api/account/usage'))).toEqual([])
  })

  it("a refusal to make a space says what the limit is, in the page's language", async () => {
    m = await mount(
      <NameDialog
        open
        onOpenChange={() => {}}
        title="x"
        initial="Notes"
        submitLabel="make"
        onSubmit={() =>
          Promise.reject(
            new ApiError(
              403,
              'quota_exceeded',
              'you already own 3 spaces',
              undefined,
              undefined,
              undefined,
              undefined,
              { quota: 'spaces', limit: 3, used: 3 },
            ),
          )
        }
      />,
      { fixtures: { mode: 'accounts' } },
    )
    await settle(() => document.querySelector('[role="dialog"] form') !== null, 'the dialog')
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === 'make'))
    await settle(
      () => (document.querySelector('[role="dialog"]')?.textContent ?? '').includes(tu.account.createRefused(3)),
      'the refusal',
    )
  })
})
