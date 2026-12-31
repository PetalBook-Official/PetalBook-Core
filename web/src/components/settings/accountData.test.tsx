// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { reverifyData } from '@/api/fixtures/routes/reverify'
import type { MyExport } from '@/api/types'
import { Toaster } from '@/components/ui/sonner'
import { tmx } from '@/i18n/myExports'
import { myExportsEn } from '@/i18n/myExports/en-US'
import { myExportsZhCN } from '@/i18n/myExports/zh-CN'
import { tr } from '@/i18n/reverify'
import { click, installDomShims, mount, settle, type, type FxMounted, openHelp } from '@/testing/harness'
import { expectTapArea } from '@/testing/touch'
import SettingsRoute from './SettingsRoute'

// Download my account data (Settings, Profile): what it says is included, the button that asks for it (after the
// person verified again), where the last request stands.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const a = tmx.account
const DAY = 86_400_000
const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z')
const made = (state: MyExport['state'], over: Partial<MyExport> = {}): MyExport => ({
  id: `A-${state}`,
  state,
  kind: 'account',
  space: { id: '', name: '', open: false },
  folder: '',
  format: 'account',
  bytes: 4096,
  created: iso(Date.now() - 1000),
  expires: state === 'queued' || state === 'running' ? '' : iso(Date.now() + 3 * DAY - 3_600_000),
  error: '',
  warnings: [],
  missing: 0,
  ...over,
})

async function open(
  rows: MyExport[] = [],
  scene: (d: FixtureData) => void = () => undefined,
  mode: 'accounts' | 'single' = 'accounts',
) {
  m = await mount(
    <>
      <Toaster />
      <Routes>
        <Route path="/settings/:section?" element={<SettingsRoute />} />
        <Route path="*" element={<div>elsewhere</div>} />
      </Routes>
    </>,
    {
      entries: ['/settings/profile'],
      signIn: mode === 'accounts',
      fixtures: {
        mode,
        data: (d) => {
          for (const r of rows) d.myExports.push({ ...r, owner: d.auth.users[0]!.id })
          scene(d)
        },
      },
    },
  )
  if (mode === 'accounts') await settle(() => section() !== null, 'the section')
}
const section = () => document.querySelector<HTMLElement>('[data-slot="account-data"]')
const opener = () => document.querySelector<HTMLButtonElement>('[data-account-data-open]')!
const ask = () => document.querySelector<HTMLButtonElement>('[data-account-data-ask]')!
const box = () => document.querySelector<HTMLElement>('[data-slot="account-data-dialog"]')
// The request is made from the dialog the quiet button opens.
async function request() {
  await click(opener())
  await settle(() => ask() !== null, 'the dialog')
  await click(ask())
}
// The last request, as a row with its state and what can be done with it.
const status = () => section()?.querySelector<HTMLElement>('[data-export]') ?? null
const posts = () => m!.requests.filter((r) => r.method === 'POST' && r.url === '/api/account/export')
const dialog = () => document.querySelector<HTMLElement>('[data-testid="reverify-dialog"]')

describe('the section', () => {
  it('is one quiet row until asked: a title, a "?" and an outline button, no list', async () => {
    await open()
    expect(section()!.textContent).toContain(a.copyTitle)
    expect(section()!.textContent).not.toContain(a.copyHelp)
    expect(section()!.querySelector('[data-slot="help-popover"]')).not.toBeNull()
    expect(opener().textContent).toContain(a.open)
    expect(opener().className).not.toContain('bg-primary')
    expect(section()!.textContent).not.toContain(a.includes[0])
    expect(box()).toBeNull()
    expect(posts()).toHaveLength(0)
    expect(status()).toBeNull()
    expect(await openHelp(section()!)).toContain(a.copyHelp)
  })

  it('says in its dialog what is included and what is not, and that the person is asked to verify again', async () => {
    await open()
    await click(opener())
    await settle(() => box() !== null, 'the dialog')
    const text = box()!.textContent!
    expect(text).toContain(a.dialogTitle)
    for (const line of a.includes) expect(text).toContain(line)
    expect(text).toContain(a.notIncluded)
    expect(text).toContain(a.limits)
    // Opening it asks for nothing: only the confirm button does.
    expect(posts()).toHaveLength(0)
    expect(ask().textContent).toContain(a.confirm)
  })

  it('keeps its controls a finger can press', async () => {
    await open()
    expectTapArea(opener())
  })

  it('is not offered on a server of one person', async () => {
    await open([], undefined, 'single')
    expect(section()).toBeNull()
    expect(document.body.textContent).not.toContain(a.title)
  })
})

describe('where the last request stands', () => {
  it('a queued one waits and cannot be asked for again', async () => {
    await open([made('queued')])
    await settle(() => status() !== null, 'the state')
    expect(status()!.dataset.state).toBe('queued')
    // The state is said once: by the dot's label, not again beside it.
    const text = section()!.textContent!
    expect(document.querySelector('[data-slot="account-data-status"]')).toBeNull()
    expect(text.split(tmx.state.queued).length - 1).toBe(1)
    expect(opener().disabled).toBe(true)
  })

  it('a ready one is downloaded here, and deleted here before another is asked for', async () => {
    await open([made('ready', { created: iso(Date.now() - DAY - 60_000) })])
    await settle(() => status() !== null, 'the row')
    expect(status()!.querySelector('a[download]')!.getAttribute('href')).toBe('/api/exports/A-ready/download')
    expect(opener().disabled).toBe(true)
    expect(document.querySelector('[data-slot="account-data-ready-note"]')!.textContent).toBe(a.readyNote)
    await click(status()!.querySelector<HTMLElement>('[data-export-remove]'))
    const alert = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
    await settle(() => alert() !== null, 'the question')
    await click([...alert()!.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === tmx.delete))
    await settle(() => status() === null, 'the row to go')
    await settle(() => !opener().disabled, 'the button to come back')
  })

  it("a ready one of today says when another can be asked for, not to delete it: the day's limit stays", async () => {
    await open([made('ready')])
    await settle(() => status() !== null, 'the row')
    const wait = () => document.querySelector('[data-slot="account-data-wait"]')
    expect(wait()).not.toBeNull()
    expect(document.querySelector('[data-slot="account-data-ready-note"]')).toBeNull()
    expect(opener().disabled).toBe(true)
  })

  it('a failed one says why, and can be asked for again; so can an expired one', async () => {
    await open([made('failed', { error: 'the room is <b>full</b>' })])
    await settle(() => status() !== null, 'the state')
    expect(status()!.textContent).toContain(tmx.reason('the room is <b>full</b>'))
    expect(status()!.querySelector('b')).toBeNull()
    expect(opener().disabled).toBe(false)
    await m!.unmount()
    m = undefined
    await open([made('expired')])
    await settle(() => status() !== null, 'the state')
    expect(status()!.textContent).toContain(tmx.state.expired)
    expect(opener().disabled).toBe(false)
  })

  it('shows only the account data, not an export of a space', async () => {
    await open([
      made('ready', {
        id: 'E-space',
        kind: 'space',
        format: 'md',
        space: { id: 'default', name: 'Notes', open: true },
      }),
    ])
    await settle(() => document.querySelector('[data-slot="account-data"]') !== null, 'the section')
    expect(status()).toBeNull()
    expect(opener().disabled).toBe(false)
  })
})

describe('asking for it', () => {
  it('makes the request, says it was made, and shows it waiting', async () => {
    await open()
    await request()
    // The state and the note that it was made come from two renders: wait for both.
    await settle(() => status() !== null && !!document.body.textContent?.includes(a.started), 'the state and the note')
    expect(posts()).toHaveLength(1)
    expect(status()!.dataset.state).toBe('queued')
    expect(document.body.textContent).toContain(a.started)
    expect(opener().disabled).toBe(true)
  })

  it('asks to verify again first when the session is not fresh, and goes on with the request by itself', async () => {
    await open([], (d) => void (d.auth.reverify = reverifyData({ stale: true })))
    await request()
    await settle(() => dialog() !== null, 'the dialog')
    expect(dialog()!.textContent).toContain(tr.title)
    expect(status()).toBeNull()
    await type(dialog()!.querySelector<HTMLInputElement>('input[type="password"]')!, 'right')
    await click(
      [...dialog()!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === tr.passwordSubmit),
    )
    await settle(() => status() !== null, 'the state')
    expect(dialog()).toBeNull()
    // The refused request was made again, once it was verified.
    expect(posts()).toHaveLength(2)
    expect(status()!.dataset.state).toBe('queued')
  })

  it('stays as it was when the person gives up verifying', async () => {
    await open([], (d) => void (d.auth.reverify = reverifyData({ stale: true })))
    await request()
    await settle(() => dialog() !== null, 'the dialog')
    await click(
      [...dialog()!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(tr.cancel)),
    )
    await settle(() => dialog() === null && !opener().disabled, 'the dialog to close and the button to be free')
    expect(status()).toBeNull()
  })
})

describe("the day's limit", () => {
  const wait = () => document.querySelector<HTMLElement>('[data-slot="account-data-wait"]')
  const madeAgo = (ms: number) => (d: FixtureData) =>
    void d.accountMade.push({ owner: d.auth.users[0]!.id, at: iso(Date.now() - ms) })

  it('holds the button and says how long is left, in hours and minutes', async () => {
    await open([], madeAgo(6 * 60_000))
    await settle(() => wait() !== null, 'the time left')
    expect(opener().disabled).toBe(true)
    expect([a.again(1434), a.again(1435)]).toContain(wait()!.textContent)
  })

  it('writes the time left in both languages', () => {
    expect(myExportsEn.account.again(1434)).toBe('You can request a copy again in 23 h 54 min.')
    expect(myExportsEn.account.again(60)).toBe('You can request a copy again in 1 h.')
    expect(myExportsEn.account.again(1)).toBe('You can request a copy again in 1 min.')
    expect(myExportsZhCN.account.again(1434)).toBe('可在 23 小时 54 分钟后再次申请。')
    expect(myExportsZhCN.account.again(5)).toBe('可在 5 分钟后再次申请。')
  })

  it('comes back when the day is over', async () => {
    await open([], madeAgo(DAY + 60_000))
    await settle(() => status() === null && !opener().disabled, 'the button')
    expect(wait()).toBeNull()
  })

  it('holds the button after a refusal for the limit, which the page did not know yet', async () => {
    await open()
    expect(opener().disabled).toBe(false)
    // The person asked from another window since the page was read.
    madeAgo(60_000)(m!.fx.data)
    await request()
    await settle(() => wait() !== null, 'the time left')
    expect(posts()).toHaveLength(1)
    expect(opener().disabled).toBe(true)
  })

  it('does not hold a failed one: it can be asked for again at once', async () => {
    await open([made('failed', { error: 'No room' })])
    await settle(() => status() !== null, 'the state')
    expect(wait()).toBeNull()
    expect(opener().disabled).toBe(false)
    await request()
    await settle(() => status()?.dataset.state === 'queued', 'the new request')
    expect(posts()).toHaveLength(1)
  })
})
