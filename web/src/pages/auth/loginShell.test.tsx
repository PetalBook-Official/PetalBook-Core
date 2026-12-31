// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { renderToStaticMarkup } from 'react-dom/server'
import type { FixtureOptions } from '@/api/fixtures/data/model'
import { signinEn } from '@/i18n/signin/en-US'
import { signinZhCN } from '@/i18n/signin/zh-CN'
import { ts } from '@/i18n/signin'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { EmailCodeStep } from '@/components/auth/EmailCodeStep'
import { ProviderLinks, providerButtonClass, SSO_BUTTON, TILE_TEXT, TileGrid } from '@/components/auth/ProviderButtons'
import { splitWays } from '@/components/auth/ProviderButtons'
import LoginPage from './LoginPage'
import SetupPage from './SetupPage'
import { ForgotPage, RegisterPage } from './MailPages'

// The sign-in page's brand buttons and copy, and the one shell every page before the app shares.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const routes = (
  <Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="/setup" element={<SetupPage />} />
    <Route path="/register" element={<RegisterPage />} />
    <Route path="/forgot" element={<ForgotPage />} />
  </Routes>
)

async function open(path: string, fixtures: FixtureOptions = {}) {
  m = await mount(routes, { entries: [path], fixtures: { mode: 'accounts', emailFirst: false, ...fixtures } })
  await settle(() => document.querySelector('main') !== null, 'the page')
}

const branded: FixtureOptions = {
  providers: [
    { slug: 'google', kind: 'oidc', name: 'Google', icon: 'preset:google' },
    { slug: 'apple', kind: 'oidc', name: 'Apple', icon: 'preset:apple' },
    { slug: 'github', kind: 'github', name: 'GitHub', icon: 'preset:github' },
    { slug: 'company', kind: 'oidc', name: 'Company SSO' },
  ],
}
const routedSso: FixtureOptions = {
  ssoDomains: { 'acme.example': { slug: 'a', kind: 'oidc', name: 'Acme', icon: '', start: '/x', enforced: true } },
}
// Everything the first step lists, with the part behind its button.
async function openAll() {
  await settle(() => buttons().length === 3, 'the short list')
  await click([...document.querySelectorAll('button')].find((b) => b.textContent === ts.login.moreWays)!)
  await settle(() => buttons().length === 4, 'the whole list')
}
const buttons = () =>
  [...document.querySelectorAll<HTMLAnchorElement>('a[href^="/api/auth/"]')].map((a) => ({
    name: a.textContent,
    brand: a.querySelector('svg')?.getAttribute('data-brand') ?? null,
  }))

describe('the list of the first step', () => {
  const p = (slug: string, brand = '') => ({
    slug,
    kind: 'oidc' as const,
    name: slug,
    icon: brand && `preset:${brand}`,
  })
  const names = (list: { slug: string }[]) => list.map((x) => x.slug)

  it('is whole up to three ways in', () => {
    const s = splitWays([p('a'), p('b')], true)
    expect([names(s.shown), names(s.rest), s.passkeyShown]).toEqual([['a', 'b'], [], true])
  })

  it('shows three of more, in their order', () => {
    const s = splitWays([p('a'), p('b'), p('c'), p('d')], true)
    expect([names(s.shown), names(s.rest), s.passkeyShown]).toEqual([['a', 'b', 'c'], ['d'], false])
  })

  it('never folds Google or Apple away, wherever they stand', () => {
    const s = splitWays([p('a'), p('b'), p('c'), p('google', 'google'), p('apple', 'apple')], false)
    expect([names(s.shown), names(s.rest)]).toEqual([
      ['a', 'google', 'apple'],
      ['b', 'c'],
    ])
  })

  // Apple asks that its button is seen without scrolling and is no smaller than the others (Human Interface
  // Guidelines, "Sign in with Apple"): among six providers it is still one of those that show, last as it was set.
  it('keeps Apple in view among six providers, after Google', () => {
    const six = [
      p('google', 'google'),
      p('microsoft', 'microsoft'),
      p('github', 'github'),
      p('gitlab', 'gitlab'),
      p('okta', 'okta'),
      p('apple', 'apple'),
    ]
    expect(names(splitWays(six, true).shown)).toEqual(['google', 'microsoft', 'apple'])
  })

  it('makes Apple’s row as large as the others', async () => {
    await open('/login', branded)
    await settle(() => buttons().length === 3, 'the short list')
    const rows = [...document.querySelectorAll<HTMLAnchorElement>('a[href^="/api/auth/"]')]
    const size = (a: Element) =>
      a.className.split(/\s+/).filter((c) => /^(?:min-)?[hw]-|^p[xy]-|^text-(?:xs|sm|base)/.test(c))
    expect(size(rows[1]!)).toEqual(size(rows[0]!))
    expect(size(rows[0]!)).toContain('min-h-11')
  })

  it('counts what the step lists before them', () => {
    const s = splitWays([p('a'), p('b')], true, 1)
    expect([names(s.shown), names(s.rest), s.passkeyShown]).toEqual([['a', 'b'], [], false])
  })

  it('opens the rest with a button, and closes it', async () => {
    await open('/login', branded)
    await settle(() => buttons().length === 3, 'the short list')
    const more = [...document.querySelectorAll('button')].find((b) => b.textContent === ts.login.moreWays)!
    expect(more.getAttribute('aria-expanded')).toBe('false')
    await click(more)
    expect(more.getAttribute('aria-expanded')).toBe('true')
    expect(buttons()).toHaveLength(4)
    expect(document.body.textContent).toContain(ts.login.passkeyButton)
    await click(more)
    expect(more.getAttribute('aria-expanded')).toBe('false')
    await settle(() => buttons().length === 3, 'the short list again')
  })
})

describe('provider buttons', () => {
  it('names and marks a recognized provider by its brand, and leaves a custom one plain', async () => {
    await open('/login', branded)
    await openAll()
    expect(buttons()).toEqual([
      { name: ts.login.withBrand.google, brand: 'google' },
      { name: ts.login.withBrand.apple, brand: 'apple' },
      { name: ts.login.withProvider('GitHub'), brand: 'github' },
      { name: ts.login.withProvider('Company SSO'), brand: null },
    ])
  })

  it('draws every way in as one full-width row of the same height, mark first, and the card makes its fields 44px on touch', async () => {
    await open('/login', branded)
    await openAll()
    const rows = [...document.querySelectorAll('[data-slot="tiles"] > *')]
    expect(rows.length).toBeGreaterThanOrEqual(5)
    for (const row of rows) {
      expect(row.className).toMatch(/\bmin-h-11\b/)
      expect(row.className).toMatch(/\bw-full\b/)
      // The mark comes first, before the words.
      expect(row.firstElementChild?.tagName.toLowerCase()).toBe('svg')
      expect(row.firstElementChild?.getAttribute('aria-hidden')).toBe('true')
    }
    // Apple's row is white with the border of the others in the light theme, white in the dark, the same size as the rest.
    const apple = document.querySelector('a[href^="/api/auth/oidc/apple/"]')!
    expect(apple.className).toMatch(/(^| )bg-white\b/)
    expect(apple.className).toMatch(/(^| )border-border\b/)
    expect(apple.className).toMatch(/(^| )text-black\b/)
    expect(apple.className).not.toMatch(/bg-black\b/)
    expect(apple.className).toMatch(/dark:bg-white\b/)
    expect(apple.className).toMatch(/\bmin-h-11\b/)
    expect(apple.firstElementChild?.getAttribute('data-brand')).toBe('apple')
    expect(document.querySelector('[data-slot="auth-card"]')!.className).toContain(
      '[&_[data-slot=input]]:pointer-coarse:h-11',
    )
  })

  it('the wide buttons are 44px on touch too, not the lower height of a Button there', () => {
    const heights = (classes: string) => classes.split(' ').filter((c) => /(^|:)(min-)?h-(\d|auto|fit)/.test(c))
    expect(heights(providerButtonClass('preset:google'))).toEqual(['h-fit', 'min-h-11', 'pointer-coarse:min-h-11'])
    // An organization's may be higher, for a long name.
    expect(heights(SSO_BUTTON)).toEqual(['h-fit', 'min-h-11', 'pointer-coarse:min-h-11'])
  })

  it('keeps the brand wording in both languages and puts a Chinese name against its text without spaces', () => {
    expect(signinEn.login.withBrand.apple).toBe('Sign in with Apple')
    expect(signinZhCN.login.withBrand.apple).toBe('通过 Apple 登录')
    expect(signinZhCN.login.withProvider('GitHub')).toBe('使用 GitHub 登录')
    expect(signinZhCN.login.withProvider('示例单点登录')).toBe('使用示例单点登录登录')
    expect(signinZhCN.ended.continueWith('示例单点登录')).toBe('通过示例单点登录继续')
  })
})

describe('copy', () => {
  it('calls a passkey 通行密钥 in every Chinese sign-in sentence', () => {
    const strings: string[] = []
    const walk = (v: unknown) => {
      if (typeof v === 'string') strings.push(v)
      else if (typeof v === 'function') strings.push((v as (...a: string[]) => string)('x', 'y'))
      else if (v && typeof v === 'object') Object.values(v).forEach(walk)
    }
    walk(signinZhCN)
    expect(strings.filter((s) => /passkey/i.test(s))).toEqual([])
    expect(signinZhCN.login.passkeyButton).toBe('使用通行密钥登录')
  })

  it('asks for the email or the username, whichever the person has', async () => {
    await open('/login')
    await settle(() => document.querySelector('input[autocomplete="username webauthn"]') !== null, 'the form')
    expect(document.body.textContent).toContain(ts.login.identifier)
    expect(document.querySelector('input[autocomplete="current-password"]')).not.toBeNull()
  })

  it('offers the way to reset the password and to register when the site has them', async () => {
    await open('/login', { data: (d) => ((d.auth.forgot = true), (d.auth.register = true)) })
    await settle(() => document.querySelector('a[href="/forgot"]') !== null, 'the links')
    expect(document.querySelector('a[href="/register"]')).not.toBeNull()
  })
})

describe('the shared shell', () => {
  it.each([
    ['/login', 'sign in'],
    ['/setup', 'setup'],
    ['/register', 'register'],
    ['/forgot', 'forgot'],
  ])('puts %s (%s) in the card, under the product mark', async (path) => {
    await open(path, path === '/setup' ? { setup: true } : {})
    await settle(() => document.querySelector('[data-slot="auth-card"] h1') !== null, 'the card')
    const card = document.querySelector('[data-slot="auth-card"]')!
    expect(card.querySelector('img[src$="favicon.svg"]')).not.toBeNull()
    expect(document.querySelectorAll('h1')).toHaveLength(1)
    expect(document.querySelector('[data-slot="auth-shell"]')).not.toBeNull()
  })
})

describe('the tiles and the lines around them', () => {
  it('lists each way in under the other, saying in full what it does: providers, then the passkey', async () => {
    await open('/login', { ...branded, ...routedSso })
    await openAll()
    const rows = [...document.querySelectorAll('[data-slot="tiles"] > *')]
    expect(rows.map((x) => x.textContent)).toEqual([
      ts.login.withBrand.google,
      ts.login.withBrand.apple,
      ts.login.withProvider('GitHub'),
      ts.login.withProvider('Company SSO'),
      ts.login.passkeyButton,
    ])
    // One column: every row as wide as the list.
    expect(document.querySelector('[data-slot="tiles"]')!.className).toContain('grid-cols-1')
    expect(document.body.textContent).toContain(ts.login.orSignInWith)
  })

  it('has no card on a phone: every part of the frame is for a wide window', async () => {
    await open('/login')
    await settle(() => document.querySelector('[data-slot="auth-card"]') !== null, 'the card')
    const frame = document.querySelector('[data-slot="auth-card"]')!.className.split(/\s+/)
    expect(frame.filter((c) => /^(border|rounded|shadow|bg-)/.test(c))).toEqual([])
    expect(frame).toContain('sm:border')
  })

  it('stands in the middle on every window: the room above it grows as the room below it', async () => {
    await open('/login')
    await settle(() => document.querySelector('[data-slot="auth-card"]') !== null, 'the card')
    const [above, main, below] = [...document.querySelector('[data-slot="auth-shell"]')!.children]
    expect(main.tagName).toBe('MAIN')
    for (const room of [above, below])
      expect(room.className.split(/\s+/)).toEqual(expect.arrayContaining(['grow', 'basis-0']))
    expect(main.className).not.toMatch(/(^|\s)(grow|flex-1)(\s|$)/)
  })

  it('has the heading of the account and the product line above it', async () => {
    await open('/login')
    await settle(() => document.querySelector('h1') !== null, 'the heading')
    expect(document.querySelector('h1')!.textContent).toBe(ts.login.heading('PetalBook'))
    expect(document.querySelector('[data-slot="auth-card"]')!.textContent).toContain(ts.login.tagline)
  })

  it('links the terms the site has set, and says nothing when it has none', async () => {
    await open('/login')
    await settle(() => document.querySelector('input[autocomplete="current-password"]') !== null, 'the form')
    expect(document.querySelector('[data-slot="auth-terms"]')).toBeNull()
    await m?.unmount()
    await open('/login', { data: (d) => void (d.auth.termsUrl = 'https://example.test/terms') })
    await settle(() => document.querySelector('[data-slot="auth-terms"]') !== null, 'the note')
    const a = document.querySelector<HTMLAnchorElement>('[data-slot="auth-terms"] a')!
    expect(a.getAttribute('href')).toBe('https://example.test/terms')
    expect(a.textContent).toBe(ts.login.termsNote.terms)
  })

  it('keeps the password reset and the sign-up line off the first step, and the sign-up line on every step', async () => {
    await open('/login', { ...routedSso, data: (d) => ((d.auth.forgot = true), (d.auth.register = true)) })
    await settle(() => document.querySelector('input[autocomplete="username webauthn"]') !== null, 'the first step')
    expect(document.querySelector('a[href="/forgot"]')).toBeNull()
    expect(document.querySelector('a[href="/register"]')).not.toBeNull()
    await type(document.querySelector<HTMLInputElement>('input[autocomplete="username webauthn"]')!, 'someone')
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === ts.login.next))
    await settle(() => document.querySelector('a[href="/forgot"]') !== null, 'the password step')
  })
})

describe('the email code step', () => {
  it('says where the code went and hands it over', async () => {
    const got: string[] = []
    m = await mount(<EmailCodeStep address="a@b.test" onSubmit={(c) => got.push(c)} onOther={() => {}} />, {
      entries: ['/'],
      fixtures: true,
    })
    await settle(() => document.querySelector('[data-slot="email-code-step"]') !== null, 'the step')
    expect(document.body.textContent).toContain(ts.emailCode.sent('a@b.test'))
    const input = document.querySelector<HTMLInputElement>('input[autocomplete="one-time-code"]')!
    await type(input, '123456')
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === ts.emailCode.submit))
    expect(got).toEqual(['123456'])
  })
})

// Cut, every way in would read "Sign…" in large text on a phone (jsdom has no layout: the rule is on the classes).
it('the words of a way in take more lines in large text', () => {
  expect(TILE_TEXT).toMatch(/^min-w-0 truncate /)
  expect(TILE_TEXT).toContain('@max-[17rem]/tiles:whitespace-normal')
  const html = renderToStaticMarkup(
    <TileGrid>
      <ProviderLinks providers={[{ kind: 'oidc', slug: 'a', name: 'Company', icon: '' }]} ret="/" />
    </TileGrid>,
  )
  const words = new DOMParser().parseFromString(html, 'text/html').querySelector('[data-slot=tiles] a span')
  expect(words?.className).toBe(TILE_TEXT)
  expect(words?.closest('[data-slot=tiles]')?.className).toContain('@container/tiles')
})
