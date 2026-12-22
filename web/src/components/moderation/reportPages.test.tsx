// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import ReportPage, { publicPath } from '@/pages/ReportPage'
import RulesPage from '@/pages/RulesPage'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { setSite } from '@/testing/adminScene'
import { tmo } from '@/i18n/moderation'

// /rules and /report (docs/api.md, "Reports and content rules"): both open signed in or out, and only where the server
// has accounts.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const routes = (
  <Routes>
    <Route path="/rules" element={<RulesPage />} />
    <Route path="/report" element={<ReportPage />} />
    <Route path="*" element={<div>elsewhere</div>} />
  </Routes>
)

const CONTACT = 'help@example.test'
function scene(d: FixtureData) {
  setSite(d, 'legal.contact', CONTACT)
  const s = d.spaces[0]
  s.publishing.section = { ...s.publishing.section, site: true, slug: 'handbook' }
}
const open = async (path: string, signIn: boolean, mode: 'accounts' | 'single' = 'accounts') => {
  m = await mount(routes, { entries: [path], signIn, fixtures: { mode, data: scene } })
}
const text = () => document.body.textContent ?? ''
const page = (slot: string) => document.querySelector<HTMLElement>(`[data-slot="${slot}"]`)

describe('the content rules', () => {
  for (const signIn of [false, true])
    it(`are read ${signIn ? 'signed in' : 'signed out'}, with the contact address under them`, async () => {
      await open('/rules', signIn)
      await settle(() => page('content-rules') !== null, 'the rules')
      for (const item of tmo.rules.items) expect(page('content-rules')!.textContent).toContain(item)
      await settle(() => page('auth-contact') !== null, 'the contact line')
      expect(page('auth-contact')!.querySelector('a')!.getAttribute('href')).toBe(`mailto:${CONTACT}`)
      expect(text()).toContain(signIn ? tmo.rules.back : tmo.rules.signIn)
    })
})

describe('the report page', () => {
  const address = `/report?page=${encodeURIComponent('/p/handbook/')}`

  it('takes only a public page’s path', () => {
    expect(publicPath('/p/handbook/a?x=1#y')).toBe('/p/handbook/a')
    expect(publicPath('/s/default')).toBe('')
    expect(publicPath('https://example.test/p/a/')).toBe('')
    expect(publicPath(null)).toBe('')
  })

  it('tells a visitor how to write and to sign in, and offers no form', async () => {
    await open(address, false)
    await settle(() => text().includes(tmo.reportPage.signedOut), 'the page')
    const link = [...page('report-page')!.querySelectorAll('a')].find((a) => a.textContent === tmo.reportPage.signIn)!
    expect(link.getAttribute('href')).toContain('/login')
    expect(text()).not.toContain(tmo.report.publisher)
  })

  it('lets a signed-in person report the publisher', async () => {
    await open(address, true)
    await settle(() => text().includes(tmo.report.publisher), 'the buttons')
    await click(
      [...page('report-page')!.querySelectorAll('button')].find((b) => b.textContent === tmo.report.publisher),
    )
    await settle(() => page('report-dialog') !== null, 'the dialog')
    expect(page('report-dialog')!.textContent).toContain(tmo.report.title.publisher)
  })

  it('says what to do when no page is named', async () => {
    await open('/report', true)
    await settle(() => text().includes(tmo.reportPage.noPage), 'the help')
  })

  it('is not there on a server without accounts', async () => {
    await open('/rules', false, 'single')
    await settle(() => !text().includes(tmo.rules.intro) && text() !== '', 'not the rules')
    expect(page('content-rules')).toBeNull()
  })
})
