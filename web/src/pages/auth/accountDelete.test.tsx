// @vitest-environment jsdom
// The public page where the deletion of an account can be asked for without the app (docs/api.md, "Deleting your own
// account", "Without the app"). Google Play asks that it names the app, gives the steps and says what is kept.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData, FixtureOptions } from '@/api/fixtures/data/model'
import { addTenant, ownRule, setSite } from '@/testing/adminScene'
import { t } from '@/i18n'
import { tda } from '@/i18n/deleteAccount'
import { ACCOUNT_DELETION_DAYS, APPLE_DELETION_DAYS } from '@/lib/accountDeletion'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { loginUrl } from '@/lib/auth'
import { parseAddress, addressFor } from '@/lib/orgAddress'
import AccountDeletePage from './AccountDeletePage'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const SECTION = '/settings/profile#delete-account-heading'
const page = () => document.querySelector<HTMLElement>('[data-slot="account-delete"]')
const text = () => document.body.textContent ?? ''
const action = () => document.querySelector<HTMLAnchorElement>('[data-account-delete-go]')

async function open(signIn: boolean, fixtures: FixtureOptions = {}) {
  m = await mount(
    <Routes>
      <Route path="/account/delete" element={<AccountDeletePage />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>,
    { entries: ['/account/delete'], signIn, fixtures: { mode: 'accounts', ...fixtures } },
  )
  await settle(() => page() !== null || text().includes('elsewhere'), 'the page')
}

describe('/account/delete', () => {
  it('signed out: names the app, says how and what is kept, and leads to the sign-in and back to the section', async () => {
    await open(false)
    expect(document.querySelector('h1')!.textContent).toContain(t.appName)
    expect(page()!.querySelectorAll('ol > li')).toHaveLength(3)
    expect(page()!.textContent).toContain(tda.intro)
    expect(page()!.textContent).toContain(tda.kept)
    expect(page()!.textContent).toContain(tda.grace(ACCOUNT_DELETION_DAYS))
    expect(page()!.textContent).toContain(tda.page.records)
    // How long is the site's to set, and may be without an end: no period is promised, and none is named without a policy.
    expect(page()!.textContent).not.toMatch(/limited time|有限时间/)
    expect(page()!.textContent).not.toContain(tda.page.periods)
    expect(page()!.textContent).toContain(tda.page.apple(APPLE_DELETION_DAYS))
    expect(page()!.querySelector('input')).toBeNull()
    expect(action()!.textContent).toBe(tda.page.signIn)
    expect(action()!.getAttribute('href')).toBe(loginUrl(SECTION))
  })

  it('signed in: one button, to the section where the account is deleted', async () => {
    await open(true)
    await settle(() => action()?.textContent === tda.page.go, 'the button')
    expect(action()!.getAttribute('href')).toBe(SECTION)
  })

  it('links the privacy policy when the site has one', async () => {
    await open(false, { data: (d: FixtureData) => void (d.auth.privacyUrl = 'https://example.test/privacy') })
    await settle(() => !!page()!.querySelector('a[href="https://example.test/privacy"]'), 'the link')
    expect(page()!.textContent).toContain(tda.page.periods)
  })

  it('says whom to ask without a sign-in: at the contact address below, when the site has one', async () => {
    await open(false)
    expect(page()!.textContent).toContain(tda.page.cannot(false))
    await m!.unmount()
    await open(false, { data: (d) => setSite(d, 'legal.contact', 'help@example.test') })
    const line = () => document.querySelector('[data-slot="auth-contact"] a')
    await settle(() => line() !== null, 'the contact line')
    expect(line()!.getAttribute('href')).toBe('mailto:help@example.test')
    expect(page()!.textContent).toContain(tda.page.cannot(true))
  })

  it('is not there without accounts', async () => {
    m = await mount(
      <Routes>
        <Route path="/account/delete" element={<AccountDeletePage />} />
      </Routes>,
      { entries: ['/account/delete'], fixtures: {} },
    )
    await settle(() => text().length > 0 && page() === null, 'no page')
    expect(action()).toBeNull()
  })

  it('belongs to no organization', () => {
    expect(addressFor(null, '/account/delete')).toBe('/account/delete')
    expect(parseAddress('/account/delete')).toEqual({ slug: null, path: '/account/delete' })
  })
})
