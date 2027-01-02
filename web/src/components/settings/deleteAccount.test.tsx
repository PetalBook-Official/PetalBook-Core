// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { DEMO_MEMBER } from '@/api/fixtures/data/people'
import { reverifyData } from '@/api/fixtures/routes/reverify'
import type { AccountDeletionPlan } from '@/api/accountDeletion'
import { Toaster } from '@/components/ui/sonner'
import { tda } from '@/i18n/deleteAccount'
import { deleteAccountEn } from '@/i18n/deleteAccount/en-US'
import { deleteAccountZhCN } from '@/i18n/deleteAccount/zh-CN'
import { tr } from '@/i18n/reverify'
import { absoluteTime } from '@/lib/time'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { expectTapArea } from '@/testing/touch'
import SettingsRoute from './SettingsRoute'

// Delete account (Settings, Profile, at the bottom; docs/api.md, "Deleting your own account"): what it does, what keeps
// it from being done now with where to fix it, a way to export first, and the dialog that asks when and for the
// username, then signs the page out.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

// Another site administrator, so that the one signed in (admin) is not the last.
const notLast = (d: FixtureData) => void d.auth.users.push({ ...DEMO_MEMBER, siteAdmin: true })

async function open(scene: (d: FixtureData) => void = () => undefined) {
  m = await mount(
    <>
      <Toaster />
      <Routes>
        <Route path="/settings/:section?" element={<SettingsRoute />} />
        <Route path="/login" element={<div data-testid="login">sign in</div>} />
        <Route path="*" element={<div>elsewhere</div>} />
      </Routes>
    </>,
    { entries: ['/settings/profile'], signIn: true, fixtures: { mode: 'accounts', data: scene } },
  )
  await settle(() => row() !== null, 'the row')
  await click(row())
  await settle(() => section() !== null && !!section()!.textContent?.includes(tda.grace(7)), 'the section')
}
const row = () => document.querySelector<HTMLButtonElement>('[data-delete-account-row]')
const section = () => document.querySelector<HTMLElement>('[data-slot="delete-account"]')
const opener = () => document.querySelector<HTMLButtonElement>('[data-delete-account-open]')!
const exporter = () => document.querySelector<HTMLAnchorElement>('[data-delete-account-export]')!
const blockers = () => document.querySelector<HTMLElement>('[data-slot="delete-account-blockers"]')
const box = () => document.querySelector<HTMLElement>('[data-slot="delete-account-dialog"]')
const confirmButton = () => document.querySelector<HTMLButtonElement>('[data-delete-account-confirm]')!
const typed = () => box()!.querySelector<HTMLInputElement>('#delete-account-confirm')!
const posts = () => m!.requests.filter((r) => r.method === 'POST' && r.url === '/api/account/deletion')
const reverify = () => document.querySelector<HTMLElement>('[data-testid="reverify-dialog"]')
const signedOutPage = () => document.querySelector('[data-testid="login"]')

async function openDialog() {
  await settle(() => !opener().disabled, 'the button')
  await click(opener())
  await settle(() => box() !== null, 'the dialog')
}

describe('the section', () => {
  it('is one row until it is pressed: nothing of it, and no way to delete, is on the page', async () => {
    await open(notLast)
    await click(row())
    await settle(() => section() === null, 'closed')
    expect(row()!.getAttribute('aria-expanded')).toBe('false')
    expect(row()!.textContent).toBe('')
    expect(document.getElementById('delete-account-heading')!.textContent).toBe(tda.title)
    expect(opener()).toBeNull()
    expect(document.body.textContent).not.toContain(tda.intro)
    expectTapArea(row())
    await click(row())
    expect(row()!.getAttribute('aria-expanded')).toBe('true')
    await settle(() => opener() !== null, 'open again')
    expect(posts()).toEqual([])
  })

  it('is open when the address names it', async () => {
    m = await mount(
      <Routes>
        <Route path="/settings/:section?" element={<SettingsRoute />} />
      </Routes>,
      { entries: ['/settings/profile#delete-account-heading'], signIn: true, fixtures: { mode: 'accounts' } },
    )
    await settle(() => section() !== null, 'the explanation')
    expect(row()!.getAttribute('aria-expanded')).toBe('true')
  })

  it('says what deleting does, with the days from the server, and offers to export first', async () => {
    await open(notLast)
    const text = section()!.textContent!
    expect(text).toContain(tda.intro)
    expect(text).toContain(tda.grace(7))
    expect(exporter().getAttribute('href')).toBe('/settings/profile#account-data-heading')
    expect(blockers()).toBeNull()
    expect(opener().disabled).toBe(false)
  })

  it('keeps its controls a finger can press', async () => {
    await open(notLast)
    expectTapArea(opener())
    expectTapArea(exporter())
  })

  it('names the last site administrator as a blocker, with where to fix it, and offers no deletion', async () => {
    await open()
    await settle(() => blockers() !== null, 'the blockers')
    expect(blockers()!.textContent).toContain(tda.blockers.last_admin)
    const link = blockers()!.querySelector<HTMLAnchorElement>('[data-blocker="last_admin"] a')!
    expect(link.getAttribute('href')).toBe('/admin/users')
    expect(link.textContent).toBe(tda.toUsers)
    expect(opener().disabled).toBe(true)
  })

  it('links each organization and each space a blocker names to where it is fixed', async () => {
    await open(notLast)
    const plan: AccountDeletionPlan = {
      graceDays: 7,
      delete: [],
      transfer: [],
      leave: [],
      revoke: { tokens: 0, grants: 0, passkeys: 0, identities: 0, sessions: 1, connections: [] },
      groups: 0,
      bytes: 0,
      blockers: [
        { reason: 'last_org_admin', message: '', tenants: [{ id: 'T1', slug: 'acme', name: 'Acme' }] },
        { reason: 'needs_heir', message: '', spaces: [{ id: 'S1', name: 'Readers' }] },
      ],
    }
    m!.fx.reply('GET', '/api/account/deletion', plan)
    await m!.qc.invalidateQueries({ queryKey: ['account', 'deletion'] })
    await settle(() => blockers() !== null, 'the blockers')
    const org = blockers()!.querySelector<HTMLAnchorElement>('[data-blocker="last_org_admin"] a')!
    expect(org.getAttribute('href')).toBe('/admin/t/T1/users')
    expect(org.textContent).toBe(tda.orgMembers('Acme'))
    const space = blockers()!.querySelector<HTMLAnchorElement>('[data-blocker="needs_heir"] a')!
    expect(space.getAttribute('href')).toBe('/settings/members?space=S1')
    expect(space.textContent).toBe(tda.spaceMembers('Readers'))
  })
})

describe('the dialog', () => {
  it('shows the plan, offers 7 days or now, and asks for the username before the button works', async () => {
    await open(notLast)
    await openDialog()
    const text = box()!.textContent!
    expect(text).toContain(tda.dialogTitle('admin'))
    expect(text).toContain(tda.deleteHeading)
    expect(text).toContain(tda.personal)
    expect(text).toContain(tda.scheduled(7))
    expect(text).toContain(tda.now)
    expect(box()!.querySelector<HTMLInputElement>('input[value="scheduled"]')!.checked).toBe(true)
    expect(confirmButton().disabled).toBe(true)
    await type(typed(), 'Admin')
    expect(confirmButton().disabled).toBe(true)
    await type(typed(), 'admin')
    expect(confirmButton().disabled).toBe(false)
    expect(posts()).toHaveLength(0)
    for (const r of box()!.querySelectorAll('label:has(input[type="radio"])')) expectTapArea(r)
  })

  it('schedules the deletion, and goes to the sign-in page saying when it happens and how to cancel', async () => {
    await open(notLast)
    await openDialog()
    await type(typed(), 'admin')
    const due = () => absoluteTime(new Date(Math.floor(Date.now() / 1000) * 1000 + 7 * 86_400_000).toISOString())
    const before = due()
    await click(confirmButton())
    await settle(() => signedOutPage() !== null, 'the sign-in page')
    expect(posts()).toHaveLength(1)
    expect(JSON.parse(posts()[0].body!)).toEqual({ mode: 'scheduled', confirm: 'admin' })
    // The notice names the day the server answered, to the minute: a minute may end between the click and here.
    const days = [before, due()]
    await settle(() => days.some((day) => document.body.textContent!.includes(tda.doneScheduled(day))), 'the notice')
  })

  it('deletes now when chosen', async () => {
    await open(notLast)
    await openDialog()
    await click(box()!.querySelector<HTMLInputElement>('input[value="now"]')!)
    await type(typed(), 'admin')
    await click(confirmButton())
    await settle(() => signedOutPage() !== null, 'the sign-in page')
    expect(JSON.parse(posts()[0].body!)).toEqual({ mode: 'now', confirm: 'admin' })
    await settle(() => document.body.textContent!.includes(tda.doneNow), 'the notice')
  })

  it('asks to verify again first when the session is not fresh', async () => {
    await open((d) => {
      notLast(d)
      d.auth.reverify = reverifyData({ stale: true })
    })
    await openDialog()
    await type(typed(), 'admin')
    await click(confirmButton())
    await settle(() => reverify() !== null, 'the verification')
    expect(reverify()!.textContent).toContain(tr.title)
    expect(posts()).toHaveLength(0)
    await type(reverify()!.querySelector<HTMLInputElement>('input[type="password"]')!, 'right')
    await click(
      [...reverify()!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === tr.passwordSubmit),
    )
    await settle(() => signedOutPage() !== null, 'the sign-in page')
    expect(posts()).toHaveLength(1)
  })

  it('says why when the server refuses, and stays', async () => {
    await open(notLast)
    await openDialog()
    m!.fx.fail('POST', '/api/account/deletion', 409, { code: 'deletion_blocked' })
    await type(typed(), 'admin')
    await click(confirmButton())
    await settle(() => box()!.textContent!.includes(tda.failed), 'the refusal')
    expect(signedOutPage()).toBeNull()
  })
})

describe('the words', () => {
  it('has the same keys in both languages', () => {
    expect(Object.keys(deleteAccountEn).sort()).toEqual(Object.keys(deleteAccountZhCN).sort())
    expect(Object.keys(deleteAccountEn.blockers).sort()).toEqual(Object.keys(deleteAccountZhCN.blockers).sort())
  })
})
