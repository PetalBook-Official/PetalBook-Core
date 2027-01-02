// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { showSpot } from '@/components/find/spot'
import { t } from '@/i18n'
import { tda } from '@/i18n/deleteAccount'
import { tm } from '@/i18n/mail'
import { tp } from '@/i18n/people'
import { click, installDomShims, mount, openLines, settle, type FxMounted } from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// The inner pages of one's own settings and General keep what is long or seldom used behind a press on its row. Nothing
// is lost by it, what needs attention stays in view, and what leads to a place in a closed row opens it.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

async function open(path: string, data: (d: FixtureData) => void = () => undefined) {
  m = await mount(
    <Routes>
      <Route path="/settings/:section?" element={<SettingsRoute />} />
    </Routes>,
    { entries: [path], signIn: true, fixtures: { mode: 'accounts', data } },
  )
}
const page = () => document.querySelector<HTMLElement>('[data-slot="settings-page"]')!
const row = (id: string) => document.querySelector<HTMLElement>(`[aria-labelledby="${id}"]`)
const press = (id: string) => row(id)?.querySelector<HTMLButtonElement>('[data-spot-opens]') ?? null
const ready = (id: string) => settle(() => press(id) !== null, id)

const unverified = (d: FixtureData) => {
  d.auth.forgot = true
  d.features['accounts.multipleEmails'] = false
  Object.assign(d.auth.users[0], { email: 'admin@example.test', emailVerified: false })
}

describe('the calm pages of settings', () => {
  it('says an address that is not verified, with the way to verify it, without a press', async () => {
    await open('/settings/profile', unverified)
    await ready('delete-account-heading')
    await settle(
      () => [...page().querySelectorAll('button')].some((b) => b.textContent === tm.account.verify),
      'verify',
    )
    expect(page().textContent).toContain(tm.account.unverified)
    expect(page().querySelector('[aria-expanded="true"]')).toBeNull()
    for (const title of [tp.profile.name, tp.profile.username, tp.profile.email, tp.profile.language])
      expect(page().textContent).toContain(title)
    expect(page().textContent).toContain(tda.title)
    expect(page().textContent).not.toContain(tda.intro)
  })

  it('points down where a press opens the row itself, and onward where it leads elsewhere', async () => {
    await open('/settings/profile')
    await ready('delete-account-heading')
    const chevron = press('delete-account-heading')!.querySelector('svg')!
    expect(chevron.getAttribute('class')).toContain('lucide-chevron-down')
    expect(chevron.getAttribute('class')).not.toContain('rotate-180')
    await click(press('delete-account-heading'))
    expect(chevron.getAttribute('class')).toContain('rotate-180')
    const dialogRow = document.querySelector('[data-slot="profile-values"] button svg')!
    expect(dialogRow.getAttribute('class')).toContain('lucide-chevron-right')
  })

  it.each([
    ['/settings/profile', 'delete-account-heading'],
    ['/settings/general', 'space-name-title'],
    ['/settings/general', 'home-heading'],
    ['/settings/general', 'inbox-title'],
    ['/settings/general', 'space-icon-title'],
  ])('has %s#%s open when the address names it', async (path, id) => {
    await open(`${path}#${id}`)
    await ready(id)
    expect(press(id)!.getAttribute('aria-expanded')).toBe('true')
  })

  it('opens the row a search has found, and only that one', async () => {
    await open('/settings/general')
    await ready('inbox-title')
    await ready('space-name-title')
    await act(async () => {
      showSpot({ text: t.inboxSetting.title }, window.location.pathname)
    })
    await settle(() => press('inbox-title')!.getAttribute('aria-expanded') === 'true', 'opened')
    expect(press('space-name-title')!.getAttribute('aria-expanded')).toBe('false')
  })

  it('keeps every setting of General within a press', async () => {
    await open('/settings/general')
    const rows = ['space-name-title', 'space-icon-title', 'inbox-title', 'space-third-party-title', 'home-heading']
    for (const id of rows) await ready(id)
    await openLines(page())
    expect(page().querySelector('#space-name')).not.toBeNull()
    expect(page().querySelector('#inbox-folder')).not.toBeNull()
    expect(row('space-icon-title')!.querySelector('input[type="file"]')).not.toBeNull()
    expect(row('space-third-party-title')!.querySelector('[role="radiogroup"]')).not.toBeNull()
    expect(row('home-heading')!.querySelector('[role="tablist"]')).not.toBeNull()
    expect(page().querySelector('a[href$="/check"]')).not.toBeNull()
    expect(page().querySelector('#auto-cleanup-on')).not.toBeNull()
  })
})
