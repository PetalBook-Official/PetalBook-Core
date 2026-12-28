// @vitest-environment jsdom
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FixtureOptions } from '@/api/fixtures/data/model'
import { ts } from '@/i18n/signin'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import LoginPage from './LoginPage'

// "More ways to sign in" (components/auth/WaysReveal): while the rows are open the room above the card is held, so they
// open downwards and the button stays where it was pressed. jsdom lays nothing out: every height is what a test says.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.documentElement.scrollTop = 0
})

const four: FixtureOptions = {
  providers: ['google', 'apple', 'github', 'gitlab'].map((n) => ({
    slug: n,
    kind: 'oidc' as const,
    name: n,
    icon: `preset:${n}`,
  })),
}

async function open(fixtures: FixtureOptions = {}) {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(100)
  m = await mount(
    <Routes>
      <Route path="/login" element={<LoginPage />} />
    </Routes>,
    { entries: ['/login'], fixtures: { mode: 'accounts', emailFirst: false, ...four, ...fixtures } },
  )
  await settle(() => more() !== undefined, 'the button')
}
const more = () =>
  [...document.querySelectorAll<HTMLButtonElement>('button[aria-expanded]')].find((b) =>
    [b.textContent, b.getAttribute('aria-label')].includes(ts.login.moreWays),
  )
const above = () => document.querySelector<HTMLElement>('[data-slot="auth-shell"] > :first-child')!.style.flex
const HELD = '0 0 100px'

describe('the room above the card', () => {
  it('is held while the rows are open, and let go when they have closed', async () => {
    await open()
    expect(above()).toBe('')
    await click(more())
    expect(above()).toBe(HELD)
    await click(more())
    expect(above()).toBe('')
  })

  it('is let go on another step, also when the rows stay open', async () => {
    // A domain with single sign-on makes the page ask for the address first.
    const sso = { slug: 'a', kind: 'oidc' as const, name: 'Acme', icon: '', start: '/x', enforced: true }
    await open({ ssoDomains: { 'acme.example': sso }, data: (d) => void (d.auth.emailCode = false) })
    expect(document.querySelector('input[type="password"]')).toBeNull()
    await click(more())
    await type(document.querySelector<HTMLInputElement>('input[autocomplete^="username"]')!, 'someone@else.example')
    await click(document.querySelector('form button[type="submit"]'))
    await settle(() => document.querySelector('input[type="password"]') !== null, 'the password step')
    expect(more()?.getAttribute('aria-expanded')).toBe('true')
    expect(above()).toBe('')
  })

  it('is let go when the window is turned or gets another size', async () => {
    await open()
    await click(more())
    vi.stubGlobal('innerWidth', 500)
    await act(async () => void window.dispatchEvent(new Event('resize')))
    expect(above()).toBe('')
  })

  it('stays held when only the browser bars move (the same page size)', async () => {
    await open()
    await click(more())
    await act(async () => void window.dispatchEvent(new Event('resize')))
    expect(above()).toBe(HELD)
  })

  it('scrolls by what the last row lacks, and back', async () => {
    await open()
    vi.stubGlobal('innerHeight', 640)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      // The button at 500, the last row ends at 700.
      return { top: this.matches('button[aria-expanded]') ? 500 : 0, bottom: 700 } as DOMRect
    })
    await click(more())
    expect(document.documentElement.scrollTop).toBe(700 + 16 - 640)
    await click(more())
    expect(document.documentElement.scrollTop).toBe(0)
  })

  it('never scrolls the pressed button out of the window', async () => {
    await open()
    vi.stubGlobal('innerHeight', 300)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return { top: this.matches('button[aria-expanded]') ? 116 : 0, bottom: 900 } as DOMRect
    })
    await click(more())
    expect(document.documentElement.scrollTop).toBe(100)
  })
})
