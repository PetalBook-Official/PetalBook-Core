// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { ta } from '@/i18n/admin'
import { tsec } from '@/i18n/security'
import { tgd } from '@/i18n/guide'
import { tsg } from '@/i18n/setup'
import { tg } from '@/i18n/groups'
import {
  byLabel,
  click,
  installDomShims,
  locationText,
  mount,
  settle,
  type,
  type FxMounted,
  chooseChip,
  press,
} from '@/testing/harness'
import { answer, question } from '@/testing/question'
import type { FixtureData } from '@/api/fixtures/data/model'
import { makeProvider } from '@/api/fixtures/data/admin'
import type { FixtureServer } from '@/api/fixtures/server'
import type { ProviderInput, AuthProvider, SecurityNotice } from '@/api/types'
import { addProvider, setSite } from '@/testing/adminScene'
import { openLine, pressSave, saveBar } from '@/testing/settingsPage'
import { ssoErrorMessage } from '@/pages/auth/LoginPage'
import { AdminGate } from './AdminGate'
import { buildSteps, draftOf } from './securityDraft'
import { detailText } from './AuditSection'
import type { SecuritySettings } from '@/api/types'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.unstubAllGlobals()
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)
const line = (name: string) => q(`[data-setting-id="security:${name}"]`)!
const openOne = (name: string) => openLine(`security:${name}`)
const text = () => document.body.textContent ?? ''
const q = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)
const buttonWith = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.trim() === label)
const dialog = () => q('[role="alertdialog"], [role="dialog"]')!
const calls = (method: string, url: string) => m!.requests.filter((r) => r.method === method && r.url.startsWith(url))

// A sign-in provider that is there already: what its form would have sent, and what the server lists of it.
const company = {
  slug: 'company',
  name: 'Company SSO',
  input: {
    icon: 'preset:microsoft',
    oidc: { issuer: 'https://login.example/v2.0', clientId: 'id', clientSecret: 'x' },
  } satisfies ProviderInput,
}

// What a scene may set before the page opens: the sign-in settings, the providers, what the server says besides.
interface Scene {
  mode?: string
  lockMinutes?: number
  perMinute?: number
  captcha?: { provider: string; siteKey: string; hasSecret: boolean }
  providers?: { slug: string; name: string; input?: ProviderInput; extra?: Partial<AuthProvider> }[]
  passkeysAvailable?: boolean
  notices?: SecurityNotice[]
  data?: (d: FixtureData) => void
  setup?: (fx: FixtureServer) => void
  delay?: (method: string) => number
}
const sceneOf = (o: Scene) => (d: FixtureData) => {
  if (o.mode) setSite(d, 'signin.mode', o.mode)
  if (o.lockMinutes) setSite(d, 'signin.lockout.minutes', o.lockMinutes)
  if (o.perMinute) setSite(d, 'signin.perMinute', o.perMinute)
  if (o.captcha) {
    setSite(d, 'captcha.provider', o.captcha.provider)
    d.admin.captcha = { siteKey: o.captcha.siteKey, hasSecret: o.captcha.hasSecret }
  }
  for (const p of o.providers ?? []) addProvider(d, p.slug, p.name, p.input, p.extra)
  if (o.passkeysAvailable === false) d.admin.security.passkeysAvailable = false
  if (o.notices) d.admin.security.notices = o.notices
  o.data?.(d)
}

// The providers and the audit log are pages of their own.
async function openAt(path: string, o: Scene = {}) {
  m = await mount(routes, {
    entries: (fx) => {
      o.setup?.(fx)
      return [path]
    },
    signIn: true,
    fixtures: { mode: 'accounts', data: sceneOf(o) },
  })
  await settle(() => q('[data-slot="admin-layout"]') !== null, 'the administration')
}
const SETTING = '/api/admin/settings/'
// The writes the page made, in order: [key, value] of a setting, or ['credentials', body] of PUT /api/admin/security.
const writes = () =>
  m!.requests
    .filter((r) => r.method === 'PUT' && (r.url.startsWith(SETTING) || r.url === '/api/admin/security'))
    .map((r) => [
      r.url.startsWith(SETTING) ? r.url.slice(SETTING.length) : 'credentials',
      r.url.startsWith(SETTING) ? JSON.parse(r.body!).value : JSON.parse(r.body!).captcha,
    ])

describe('the captcha service form', () => {
  it('turns the contexts off before another provider takes over, then its keys, then the contexts as they were', () => {
    const on = {
      captcha: {
        provider: 'turnstile',
        siteKey: 'k',
        hasSecret: true,
        contexts: { login: { on: true, when: 'always', failures: 3 }, invite: { on: false } },
      },
    } as unknown as SecuritySettings
    const d = draftOf(on)
    expect(buildSteps(on, d)).toEqual([])
    d.provider = 'hcaptcha'
    d.siteKey = 'h'
    d.secret = 'hs'
    on.captcha.contexts.setup = on.captcha.contexts.forgot = on.captcha.contexts.register = { on: false } as never
    expect(buildSteps(on, d)).toEqual([
      { key: 'captcha.contexts', value: { login: { on: false } } },
      { key: 'captcha.provider', value: 'hcaptcha' },
      { credentials: { siteKey: 'h', secret: 'hs' } },
      { key: 'captcha.contexts', value: { login: { on: true } } },
    ])
  })
})

describe('the audit detail as key=value', () => {
  it('flattens one level and keeps it short', () => {
    expect(detailText({ method: 'password', created: true })).toBe('method=password created=true')
    expect(detailText({ from: { 'login.mode': 'dual' }, to: { 'login.mode': 'sso_first' } })).toBe(
      'from.login.mode=dual to.login.mode=sso_first',
    )
    expect(detailText({})).toBe('')
  })
})

describe('the captcha service page', () => {
  const openCaptcha = async (o: Scene = {}) => {
    await openAt('/admin/security/captcha', o)
    await settle(() => q('[data-slot="security-form"]') !== null, 'the captcha form', 750)
  }

  it('is a tab of sign-in and security', async () => {
    await openCaptcha()
    expect(document.querySelector('nav[aria-label="' + tc.nav + '"] [aria-current="page"]')?.textContent).toBe(
      tc.sections.security,
    )
    expect(line('provider').textContent).toContain(tsec.captcha.imageShort)
  })

  it('a third-party service needs a site key and a secret; a refusal keeps what was typed, and the secret is write-only', async () => {
    await openCaptcha({
      setup: (fx) =>
        fx.fail('PUT', '/api/admin/settings/captcha.provider', 409, { code: 'captcha_needs_public_url' }, { times: 1 }),
    })
    await openOne('provider')
    await type(q<HTMLSelectElement>('#security-captcha-provider')!, 'turnstile')
    await pressSave()
    await settle(() => text().includes(tsec.errors.captcha_needs_public_url), 'the refusal')
    expect(line('provider').textContent).toContain(tsec.errors.captcha_needs_public_url)
    expect(q<HTMLSelectElement>('#security-captcha-provider')!.value).toBe('turnstile')
    await openOne('siteKey')
    await type(q<HTMLInputElement>('#security-sitekey')!, 'site-1')
    await openOne('secret')
    await type(q<HTMLInputElement>('#security-secret')!, 'secret-1')
    await pressSave()
    await settle(() => saveBar() === null, 'saved')
    await openOne('secret')
    await settle(() => q('[data-slot="secret-saved"]') !== null, 'the secret is saved')
    expect(writes().at(-1)).toEqual(['credentials', { siteKey: 'site-1', secret: 'secret-1' }])
    // Never shown again.
    expect(document.body.innerHTML).not.toContain('secret-1')
  })

  it('another service clears the site key, and coming back restores it', async () => {
    await openCaptcha({ captcha: { provider: 'turnstile', siteKey: 'site-1', hasSecret: true } })
    expect(line('siteKey').textContent).toContain('site-1')
    await openOne('provider')
    await type(q<HTMLSelectElement>('#security-captcha-provider')!, 'hcaptcha')
    expect(line('siteKey').textContent).toContain(tsec.notFilled)
    await openOne('provider')
    await type(q<HTMLSelectElement>('#security-captcha-provider')!, 'turnstile')
    expect(line('siteKey').textContent).toContain('site-1')
  })

  it('the site key and the secret are marked required, and a stored secret reads "saved · change"', async () => {
    await openCaptcha({ captcha: { provider: 'turnstile', siteKey: 'site-1', hasSecret: true } })
    const mark = (name: string) => line(name).querySelector('[data-slot="required-mark"]')
    expect(mark('siteKey')?.textContent).toBe('*')
    expect(mark('secret')).not.toBeNull()
    expect(mark('provider')).toBeNull()
    await openOne('siteKey')
    expect(q('#security-sitekey')!.getAttribute('aria-required')).toBe('true')
    await openOne('secret')
    expect(q('[data-slot="secret-saved"]')!.textContent).toBe(`${tsec.captcha.secretSaved} · ${tsec.captcha.replace}`)
    expect(tsec.captcha.replace).toBe(ta.daily.headerChange)
  })

  it('undoes a provider together with its key and secret', async () => {
    await openCaptcha({ captcha: { provider: 'turnstile', siteKey: 'site-1', hasSecret: true } })
    await openOne('provider')
    await type(q<HTMLSelectElement>('#security-captcha-provider')!, 'hcaptcha')
    await openOne('siteKey')
    await type(q<HTMLInputElement>('#security-sitekey')!, 'other')
    await click(line('siteKey').querySelector('[data-slot="undo-row"]'))
    expect(saveBar()).toBeNull()
    expect(line('provider').textContent).toContain(tsec.captcha.providers.turnstile)
    expect(line('secret').textContent).toContain(tsec.captcha.secretSaved)
    await openOne('secret')
    await click(buttonWith(tsec.captcha.clear))
    expect(line('secret').textContent).toContain(tsec.captcha.secretClearing)
    await click(line('secret').querySelector('[data-slot="undo-row"]'))
    expect(saveBar()).toBeNull()
  })
})

const openProviders = async (o: Scene = {}) => {
  await openAt('/admin/security/providers', o)
  await settle(() => buttonWith(tsec.providers.add) !== undefined, 'the providers page')
}

// "Add" opens the templates; a provider of one's own is the last choice.
const openPicker = async () => {
  await click(buttonWith(tsec.providers.add))
  await settle(() => q('[data-slot="template-picker"]') !== null, 'the templates')
}
// A new provider starts with the guide; most tests use the plain form under "Advanced".
const goPlain = async () => {
  await settle(() => buttonWith(tgd.advanced) !== undefined, 'the guide')
  await click(buttonWith(tgd.advanced))
}
const openCustom = async () => {
  await openPicker()
  await click(q('[data-slot="template-picker"] [data-template="custom"]')!)
  await goPlain()
  await settle(() => q('[data-slot="provider-form"]') !== null, 'the form')
}
describe('the sign-in providers', () => {
  const listed = () => [...document.querySelectorAll<HTMLElement>('[data-slot="providers"] > li')]
  const form = () => q('[data-slot="provider-form"]')!
  // A label's words, without the star of a required field.
  const words = (el: Element | null | undefined) => (el?.textContent ?? '').replace(/\*$/, '')
  const inputIn = (label: string) =>
    [...form().querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')].find(
      (i) => words(i.closest('div')?.querySelector('label')) === label || i.getAttribute('aria-label') === label,
    )!
  const labelOf = (label: string) => [...form().querySelectorAll('label')].find((l) => words(l) === label)!

  it('asks before closing a form with something entered, and not an untouched one', async () => {
    const gone = () => settle(() => q('[role="dialog"]') === null, 'closed')
    await openProviders({ providers: [company] })
    await settle(() => listed().length === 1, 'the list')
    const escape = () => press(q('[data-slot="provider-form"] input')!, 'Escape')
    await openCustom()
    await escape()
    await gone()
    await click(buttonWith(tsec.providers.add))
    await settle(() => q('[data-slot="template-picker"]') !== null, 'the templates')
    await click(q('[data-slot="template-picker"] [data-template="custom"]')!)
    await goPlain()
    expect(question()).toBeNull()
    await type(inputIn(tsec.providers.name), 'Campus')
    await escape()
    await answer(tsec.providers.discardEdits, 'keep')
    expect(inputIn(tsec.providers.name).value).toBe('Campus')
    // Back to the templates loses it as much.
    await click(buttonWith(tsec.providers.back))
    await answer(tsec.providers.discardEdits, 'keep')
    expect(inputIn(tsec.providers.name).value).toBe('Campus')
    await click([...form().querySelectorAll('button')].find((b) => b.textContent === tsec.providers.cancel))
    await answer(tsec.providers.discardEdits, 'discard')
    await gone()
  })

  it('lists the providers with their status and how many people use them', async () => {
    await openProviders({
      providers: [
        company,
        {
          slug: 'campus',
          name: 'Campus login',
          input: { kind: 'saml', saml: { metadataUrl: 'https://idp.example/m' } },
          extra: { status: { ok: false, checked: '2026-11-23T08:00:00Z', message: 'no route to host' } },
        },
      ],
    })
    await settle(() => listed().length === 2, 'the list')
    expect(listed()[0].textContent).toContain('Company SSO')
    expect(listed()[0].textContent).toContain(tsec.providers.kinds.oidc)
    expect(listed()[0].textContent).toContain(tsec.providers.statusOk)
    expect(listed()[1].textContent).toContain(tsec.providers.statusBad)
    expect(listed()[1].textContent).toContain('no route to host')
  })

  it('is two lines on a narrow screen, a third only for a fault, and the edit dialog has the rest', async () => {
    const real = window.matchMedia
    window.matchMedia = ((query: string) =>
      ({
        matches: query.includes('max-width'),
        media: query,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList) as typeof window.matchMedia
    try {
      const checked = '2026-11-23T08:00:00Z'
      await openProviders({
        providers: [
          { ...company, extra: { status: { ok: true, checked, message: '' } } },
          {
            slug: 'campus',
            name: 'Campus login',
            input: { kind: 'saml', saml: { metadataUrl: 'https://idp.example/m' } },
            extra: { status: { ok: false, checked, message: 'no route to host' } },
          },
        ],
      })
      await settle(() => listed().length === 2, 'the list')
      const [good, bad] = listed()
      expect(good.children).toHaveLength(2)
      expect(good.querySelector('[data-slot="provider-line"]')!.textContent).toBe(
        [tsec.providers.kinds.oidc, tsec.providers.statusOk, tsec.providers.people(0)].join(' · '),
      )
      expect(good.querySelector('[data-slot="badge"]')).toBeNull()
      expect(good.textContent).not.toContain('company')
      expect(good.textContent).not.toContain(tsec.providers.checked(''))
      expect(good.querySelector('[data-slot="provider-actions"]')).toBeNull()
      expect(bad.children).toHaveLength(3)
      expect(bad.querySelector('[data-slot="provider-fault"]')!.textContent).toBe('no route to host')
      await click(good.querySelector('[data-slot="provider-menu"] button'))
      await settle(() => q('[role="menuitem"]') !== null, 'the menu')
      const items = [...document.querySelectorAll('[role="menuitem"]')]
      const p = tsec.providers
      expect(items.map((i) => i.textContent)).toEqual([p.edit, p.refresh, p.test, p.delete])
      await click(items[0])
      await settle(() => q('[data-slot="provider-facts"]') !== null, 'the dialog')
      const facts = q('[data-slot="provider-facts"]')!
      expect([...document.querySelectorAll('input')].some((i) => i.value === 'company')).toBe(true)
      expect(facts.textContent).toContain(p.lastChecked)
    } finally {
      window.matchMedia = real
    }
  })

  it('guides a provider of one’s own: names and kind, what to register at the identity provider with the addresses to copy, the values, then adds it', async () => {
    await openProviders()
    await openPicker()
    await click(q('[data-slot="template-picker"] [data-template="custom"]')!)
    await settle(() => q('li[aria-current="step"]') !== null, 'the guide')
    const step = () => q('li[aria-current="step"]')!
    const inputs = () => [...step().querySelectorAll<HTMLInputElement>('input')]
    expect(step().textContent).toContain(tsg.sso.name.title)
    expect((buttonWith(tgd.next) as HTMLButtonElement).disabled).toBe(true)
    await type(inputs()[0], 'campus')
    await type(inputs()[1], 'Campus login')
    await type(q<HTMLSelectElement>('#provider-kind')!, 'saml')
    await click(buttonWith(tgd.next))
    expect(step().textContent).toContain(tsg.sso.saml.title)
    // What the identity provider needs, from the name given, each with a button to copy it.
    for (const [label, value] of [
      [tsg.sso.saml.acs, '/api/auth/saml/campus/acs'],
      [tsg.sso.saml.entity, '/api/auth/saml/campus/metadata'],
      [tsg.sso.saml.metadata, '/api/auth/saml/campus/metadata'],
    ] as const) {
      expect(step().querySelector(`[aria-label="${tgd.copyOf(label)}"]`)).not.toBeNull()
      expect(step().textContent).toContain(value)
    }
    await click(buttonWith(tgd.next))
    expect(step().textContent).toContain(tsg.sso.values.title)
    await type(
      [...step().querySelectorAll<HTMLInputElement>('input')].find((i) => i.inputMode !== 'numeric' && i.value === '')!,
      'https://idp.example/metadata',
    )
    await click(buttonWith(tgd.next))
    expect(step().textContent).toContain(tsg.sso.create.title)
    await click(buttonWith(tsg.sso.create.action))
    await settle(() => calls('POST', '/api/admin/providers').length === 1, 'the provider')
    const body = JSON.parse(calls('POST', '/api/admin/providers')[0].body!)
    expect([body.slug, body.kind, body.name, body.saml.metadataUrl]).toEqual([
      'campus',
      'saml',
      'Campus login',
      'https://idp.example/metadata',
    ])
  })

  it('copies the addresses the server says it builds them on, not the page’s own', async () => {
    await openProviders()
    await openPicker()
    await click(q('[data-slot="template-picker"] [data-template="custom"]')!)
    await settle(() => q('li[aria-current="step"]') !== null, 'the guide')
    const step = () => q('li[aria-current="step"]')!
    await type(step().querySelectorAll<HTMLInputElement>('input')[0], 'campus')
    await type(step().querySelectorAll<HTMLInputElement>('input')[1], 'Campus login')
    await type(q<HTMLSelectElement>('#provider-kind')!, 'saml')
    await click(buttonWith(tgd.next))
    expect(step().textContent).toContain('https://notes.example.test/api/auth/saml/campus/acs')
    expect(step().textContent).toContain('https://notes.example.test/api/auth/saml/campus/metadata')
    expect(step().textContent).not.toContain(window.location.origin)
  })

  it('guides an OpenID Connect provider with the redirect address to copy', async () => {
    await openProviders()
    await openPicker()
    await click(q('[data-slot="template-picker"] [data-template="custom"]')!)
    await settle(() => q('li[aria-current="step"]') !== null, 'the guide')
    const step = () => q('li[aria-current="step"]')!
    await type(step().querySelectorAll<HTMLInputElement>('input')[0], 'company')
    await type(step().querySelectorAll<HTMLInputElement>('input')[1], 'Company SSO')
    await click(buttonWith(tgd.next))
    expect(step().textContent).toContain(tsg.sso.oidc.title)
    expect(step().querySelector(`[aria-label="${tgd.copyOf(tsg.sso.oidc.redirect)}"]`)).not.toBeNull()
    expect(step().textContent).toContain('/api/auth/oidc/company/callback')
  })

  it('adds a provider from a template: the common ones first, GitLab.com under "More templates", and Google needs only the client', async () => {
    await openProviders()
    await openPicker()
    const picker = () => q('[data-slot="template-picker"]')!.textContent!
    for (const name of ['Google', 'Microsoft', 'Apple', 'GitHub']) expect(picker()).toContain(name)
    expect(picker()).not.toContain('GitLab.com')
    await click(buttonWith(tsec.providers.moreTemplates))
    await settle(() => picker().includes('GitLab.com'), 'more templates')
    await click(q('[data-slot="template-picker"] [data-template="google"]')!)
    await goPlain()
    await settle(() => q('[data-slot="template-form"]') !== null, 'the template form')
    const tform = q('[data-slot="template-form"]')!
    const field = (label: string) =>
      [...tform.querySelectorAll<HTMLInputElement>('input')].find(
        (i) => words(i.closest('div')?.querySelector('label')) === label || i.getAttribute('aria-label') === label,
      )!
    expect(field(tsec.providers.slug).value).toBe('google')
    expect(field(tsec.providers.name).value).toBe('Google')
    expect(field(tsec.providers.oidc.redirectUrl).value).toMatch(/\/api\/auth\/oidc\/google\/callback$/)
    expect(buttonWith(tsec.providers.create)!.hasAttribute('disabled')).toBe(true)
    await type(field(tsec.providers.oidc.clientId), 'g-client')
    await type(field(tsec.providers.oidc.clientSecret), 'g-secret')
    await click(buttonWith(tsec.providers.create))
    await settle(() => listed().length === 1, 'the new provider')
    expect(JSON.parse(calls('POST', '/api/admin/providers')[0].body!)).toEqual({
      template: 'google',
      slug: 'google',
      name: 'Google',
      clientId: 'g-client',
      clientSecret: 'g-secret',
    })
    expect(listed()[0].textContent).toContain(tsec.providers.classes.social)
    // Its issuer is the template's: shown, not editable.
    await click(byLabel(tsec.providers.editFor('Google')))
    await settle(() => q('[data-slot="provider-form"]') !== null, 'the edit form')
    expect(inputIn(tsec.providers.oidc.issuer).readOnly).toBe(true)
    expect(form().textContent).toContain(tsec.providers.fromTemplate('Google'))
    expect(q<HTMLSelectElement>('#provider-class')!.disabled).toBe(true)
  })

  it('Sign in with Apple asks for the team id, the key id and the .p8 key, never a client secret', async () => {
    await openProviders()
    await openPicker()
    await click(q('[data-slot="template-picker"] [data-template="apple"]')!)
    await goPlain()
    await settle(() => q('[data-slot="apple-fields"]') !== null, 'the Apple fields')
    const tform = q('[data-slot="template-form"]')!
    expect(tform.querySelector('input[type="password"]')).toBeNull()
    const field = (label: string) =>
      [...tform.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')].find(
        (i) => words(i.closest('div')?.querySelector('label')) === label,
      )!
    await type(field(tsec.providers.oidc.clientId), 'com.example.web')
    await type(field(tsec.providers.apple.teamId), 'TEAM123456')
    await type(field(tsec.providers.apple.keyId), 'KEY1234567')
    await type(field(tsec.providers.apple.privateKey), '-----BEGIN PRIVATE KEY-----\nMIGT\n-----END PRIVATE KEY-----')
    await click(buttonWith(tsec.providers.create))
    await settle(() => listed().length === 1, 'the new provider')
    expect(JSON.parse(calls('POST', '/api/admin/providers')[0].body!)).toEqual({
      template: 'apple',
      slug: 'apple',
      name: 'Apple',
      clientId: 'com.example.web',
      apple: {
        teamId: 'TEAM123456',
        keyId: 'KEY1234567',
        privateKey: '-----BEGIN PRIVATE KEY-----\nMIGT\n-----END PRIVATE KEY-----',
      },
    })
    // Editing it: the key is saved and never shown; a new key id alone is sent.
    await click(byLabel(tsec.providers.editFor('Apple')))
    await settle(() => q('[data-slot="provider-form"]') !== null, 'the edit form')
    expect(q('[data-slot="apple-fields"] [data-slot="secret-saved"]')!.textContent).toContain(
      tsec.providers.apple.keySaved,
    )
    expect(document.body.innerHTML).not.toContain('MIGT')
    await type(inputIn(tsec.providers.apple.keyId), 'KEY7654321')
    await click(buttonWith(tsec.providers.save))
    await settle(() => calls('PATCH', '/api/admin/providers/apple').length === 1, 'the change')
    expect(JSON.parse(calls('PATCH', '/api/admin/providers/apple')[0].body!)).toEqual({
      apple: { keyId: 'KEY7654321' },
    })
  })

  it('a provider of one’s own chooses its class once: single sign-on by default, social for GitHub', async () => {
    await openProviders()
    await openCustom()
    const cls = () => q<HTMLSelectElement>('#provider-class')!
    expect(cls().value).toBe('sso')
    expect(cls().disabled).toBe(false)
    await type(q<HTMLSelectElement>('#provider-kind')!, 'github')
    expect(cls().value).toBe('social')
    expect(cls().disabled).toBe(true)
  })

  it('creates a plain OAuth 2.0 provider with a nested block, no groups, and social class', async () => {
    await openProviders()
    await openCustom()
    await type(q<HTMLSelectElement>('#provider-kind')!, 'oauth2')
    expect(q<HTMLSelectElement>('#provider-class')!.value).toBe('social')
    expect(q('[data-slot="groups-fields"]')).toBeNull()
    const o = tsec.providers.oauth2
    await type(inputIn(tsec.providers.slug), 'disco')
    await type(inputIn(tsec.providers.name), 'Disco')
    await type(inputIn(o.authorizationEndpoint), 'https://d.example/authorize')
    await type(inputIn(o.tokenEndpoint), 'https://d.example/token')
    await type(inputIn(o.userinfoEndpoint), 'https://d.example/me')
    await type(inputIn(o.scopes), 'identify email')
    await type(inputIn(o.clientId), 'client-1')
    await type(inputIn(o.clientSecret), 'shh')
    await type(inputIn(o.emailVerified), 'verified')
    await click(buttonWith(tsec.providers.create))
    await settle(() => calls('POST', '/api/admin/providers').length === 1, 'the new provider')
    const post = JSON.parse(calls('POST', '/api/admin/providers')[0].body!)
    expect(post).toMatchObject({
      slug: 'disco',
      kind: 'oauth2',
      class: 'social',
      oauth2: {
        authorizationEndpoint: 'https://d.example/authorize',
        tokenEndpoint: 'https://d.example/token',
        userinfoEndpoint: 'https://d.example/me',
        scopes: ['identify', 'email'],
        authMethod: 'client_secret_basic',
        clientId: 'client-1',
        clientSecret: 'shh',
        fields: { subject: 'id', email: 'email', emailVerified: 'verified', name: '' },
      },
    })
    expect(post.groups).toBeUndefined()
  })

  it('creates an OpenID Connect provider with the fields of its kind, and shows the address to register and "saved · change"', async () => {
    await openProviders()
    await settle(() => text().includes(tsec.providers.empty), 'no providers yet')
    await openCustom()
    await type(inputIn(tsec.providers.slug), 'acme')
    await type(inputIn(tsec.providers.name), 'Acme SSO')
    await type(inputIn(tsec.providers.oidc.issuer), 'https://login.acme.example')
    await type(inputIn(tsec.providers.oidc.clientId), 'client-1')
    await type(inputIn(tsec.providers.oidc.clientSecret), 'shh')
    await click(buttonWith(tsec.providers.create))
    await settle(() => listed().length === 1, 'the new provider')
    const post = JSON.parse(calls('POST', '/api/admin/providers')[0].body!)
    expect(post).toMatchObject({
      slug: 'acme',
      kind: 'oidc',
      name: 'Acme SSO',
      oidc: {
        issuer: 'https://login.acme.example',
        clientId: 'client-1',
        clientSecret: 'shh',
        scopes: ['profile', 'email'],
      },
    })
    // Editing it shows the redirect address and that a secret is saved, but not the secret.
    await click(byLabel(tsec.providers.editFor('Acme SSO')))
    await settle(() => q('[data-slot="provider-form"]') !== null, 'the edit form')
    expect(inputIn(tsec.providers.oidc.redirectUrl).value).toBe('https://notes.example.com/api/auth/oidc/acme/callback')
    expect(q('[data-slot="secret-saved"]')!.textContent).toContain(
      `${tsec.providers.secretSaved} · ${tsec.providers.secretReplace}`,
    )
    expect(tsec.providers.secretReplace).toBe(ta.daily.headerChange)
    expect(document.body.innerHTML).not.toContain('shh')
  })

  it('marks the required fields with a star', async () => {
    await openProviders({ providers: [company] })
    await settle(() => listed().length === 1, 'the list')
    await openCustom()
    const marked = (label: string) => labelOf(label).querySelector('[data-slot="required-mark"]') !== null
    for (const l of [
      tsec.providers.slug,
      tsec.providers.name,
      tsec.providers.oidc.issuer,
      tsec.providers.oidc.clientId,
    ]) {
      expect(marked(l), l).toBe(true)
      expect(inputIn(l).getAttribute('aria-required'), l).toBe('true')
    }
    for (const l of [tsec.providers.order, tsec.providers.oidc.scopes, tsec.providers.oidc.clientSecret])
      expect(marked(l), l).toBe(false)
    await type(q<HTMLSelectElement>('#provider-kind')!, 'github')
    for (const l of [tsec.providers.github.clientId, tsec.providers.github.clientSecret])
      expect(marked(l), l).toBe(true)
    expect(marked(tsec.providers.github.baseUrl)).toBe(false)
  })

  it('SAML shows what to give the identity provider: entity id, ACS address, metadata path and certificate', async () => {
    await openProviders({
      providers: [
        {
          slug: 'campus',
          name: 'Campus login',
          input: { kind: 'saml', saml: { metadataUrl: 'https://idp.example/m' } },
        },
      ],
    })
    await settle(() => listed().length === 1, 'the list')
    await click(byLabel(tsec.providers.editFor('Campus login')))
    await settle(() => q('[data-slot="saml-readonly"]') !== null, 'the SAML fields')
    const ro = q('[data-slot="saml-readonly"]')!
    expect(ro.textContent).toContain(tsec.providers.saml.acsUrl)
    expect((ro.querySelector('[aria-label="' + tsec.providers.saml.acsUrl + '"]') as HTMLInputElement).value).toBe(
      'https://notes.example.com/api/auth/saml/campus/acs',
    )
    expect(
      (ro.querySelector('[aria-label="' + tsec.providers.saml.metadataPath + '"]') as HTMLInputElement).value,
    ).toBe('/api/auth/saml/campus/metadata')
    expect(
      (ro.querySelector('[aria-label="' + tsec.providers.saml.certificate + '"]') as HTMLTextAreaElement).value,
    ).toContain('BEGIN CERTIFICATE')
  })

  it('SAML: single logout, the identity provider’s certificates and the rotation of this service’s signing key', async () => {
    await openProviders({
      providers: [
        {
          slug: 'campus',
          name: 'Campus login',
          input: { kind: 'saml', saml: { metadataUrl: 'https://idp.example/m' } },
          extra: {
            saml: {
              ...makeProvider(
                { slug: 'campus', kind: 'saml', saml: { metadataUrl: 'https://idp.example/m' } },
                '2026-11-20T08:00:00Z',
                1,
              ).saml!,
              idpSloUrl: 'https://idp.example/slo',
              idpCertificates: [{ fingerprint: 'ab'.repeat(32), expires: '2027-01-01T00:00:00Z', subject: 'CN=idp' }],
            },
          },
        },
      ],
    })
    await settle(() => listed().length === 1, 'the list')
    await click(byLabel(tsec.providers.editFor('Campus login')))
    await settle(() => q('[data-slot="saml-readonly"]') !== null, 'the SAML fields')
    const ro = q('[data-slot="saml-readonly"]')!
    const sa = tsec.providers.saml
    expect((ro.querySelector('[aria-label="' + sa.sloUrl + '"]') as HTMLInputElement).value).toContain('/slo')
    expect((ro.querySelector('[aria-label="' + sa.idpSloUrl + '"]') as HTMLInputElement).value).toBe(
      'https://idp.example/slo',
    )
    expect(q('[data-slot="idp-certificates"]')!.textContent).toContain('ab'.repeat(32))
    // Single logout is on; turning it off is the one change sent.
    const sw = form().querySelector<HTMLElement>(`[aria-label="${sa.singleLogout}"]`)!
    expect(sw.getAttribute('aria-checked')).toBe('true')
    await click(sw)
    await click(buttonWith(tsec.providers.save))
    await settle(() => calls('PATCH', '/api/admin/providers/campus').length === 1, 'the change')
    expect(JSON.parse(calls('PATCH', '/api/admin/providers/campus')[0].body!)).toEqual({
      saml: { singleLogout: false },
    })

    // Rotation: start (the next certificate shows), finish too early (held), finish now, and the new key is the current one.
    await click(byLabel(tsec.providers.editFor('Campus login')))
    await settle(() => q('[data-slot="saml-rotation"]') !== null, 'the rotation')
    const rot = () => q('[data-slot="saml-rotation"]')!
    const inRot = (label: string) => [...rot().querySelectorAll('button')].find((b) => b.textContent?.trim() === label)
    await click(inRot(sa.rotation.start))
    await settle(() => rot().textContent!.includes(sa.rotation.nextCertificate), 'the next certificate')
    expect(calls('POST', '/api/admin/providers/campus/saml/rotate')).toHaveLength(1)
    await click(inRot(sa.rotation.finish))
    await settle(() => inRot(sa.rotation.finishNow) !== undefined, 'the hold')
    expect(rot().textContent).toContain(sa.rotation.tooEarly)
    await click(inRot(sa.rotation.finishNow))
    await settle(() => !rot().textContent!.includes(sa.rotation.nextCertificate), 'the finish')
    const fin = calls('POST', '/api/admin/providers/campus/saml/rotate/finish')
    expect(fin.map((r) => JSON.parse(r.body!))).toEqual([{ force: false }, { force: true }])
    // Canceling drops a rotation that is under way.
    await click(inRot(sa.rotation.start))
    await settle(() => inRot(sa.rotation.cancel) !== undefined, 'cancel offered')
    await click(inRot(sa.rotation.cancel))
    await settle(() => inRot(sa.rotation.start) !== undefined, 'the cancel')
    expect(calls('DELETE', '/api/admin/providers/campus/saml/rotate')).toHaveLength(1)
  })

  it('an Entra ID provider may read the groups of an overage from Microsoft Graph; no other provider is offered it', async () => {
    await openProviders({
      providers: [
        {
          slug: 'entra',
          name: 'Entra',
          input: {
            kind: 'oidc',
            oidc: { issuer: 'https://login.microsoftonline.com/t1/v2.0', clientId: 'c', clientSecret: 'x' },
          },
        },
        company,
      ],
    })
    await settle(() => listed().length === 2, 'the list')
    await click(byLabel(tsec.providers.editFor('Company SSO')))
    await settle(() => q('[data-slot="groups-fields"]') !== null, 'the groups')
    expect(q('[data-slot="groups-fields"]')!.textContent).not.toContain(tg.provider.overage)
    await click(buttonWith(tsec.providers.cancel))
    await click(byLabel(tsec.providers.editFor('Entra')))
    await settle(() => q('[data-slot="groups-fields"]') !== null, 'the groups')
    const sw = q('[data-slot="groups-fields"]')!.querySelector<HTMLElement>(`[aria-label="${tg.provider.overage}"]`)!
    expect(sw.getAttribute('aria-checked')).toBe('false')
    await click(sw)
    await click(buttonWith(tsec.providers.save))
    await settle(() => calls('PATCH', '/api/admin/providers/entra').length === 1, 'the change')
    expect(JSON.parse(calls('PATCH', '/api/admin/providers/entra')[0].body!)).toEqual({ groups: { overage: 'graph' } })
  })

  it('maps the refusals to words: a taken slug, an issuer in use, a GitHub provider that creates accounts without an organization', async () => {
    // The server refuses, in turn: a slug that is taken, an issuer in use, an issuer that is not https.
    await openProviders({
      providers: [company],
      setup: (fx) => {
        fx.fail('POST', '/api/admin/providers', 400, { code: 'oidc_issuer_invalid' }, { times: 1 })
        fx.fail('POST', '/api/admin/providers', 409, { code: 'domain_required' }, { times: 1 })
        fx.fail('POST', '/api/admin/providers', 409, { code: 'exists' }, { times: 1 })
      },
    })
    await settle(() => listed().length === 1, 'the list')
    const fill = async (slug: string, issuer: string) => {
      await openCustom()
      await type(inputIn(tsec.providers.slug), slug)
      await type(inputIn(tsec.providers.name), 'Other')
      await type(inputIn(tsec.providers.oidc.issuer), issuer)
      await type(inputIn(tsec.providers.oidc.clientId), 'c')
    }
    await fill('company', 'https://other.example')
    await click(buttonWith(tsec.providers.create))
    await settle(() => form().textContent!.includes(tsec.providers.errors.exists), 'exists')
    await type(inputIn(tsec.providers.slug), 'other')
    await type(inputIn(tsec.providers.oidc.issuer), 'https://login.example/v2.0')
    await click(buttonWith(tsec.providers.create))
    await settle(() => form().textContent!.includes(tsec.providers.errors.domain_required), 'domain required')
    await type(inputIn(tsec.providers.oidc.issuer), 'http://insecure.example')
    await click(buttonWith(tsec.providers.create))
    await settle(() => form().textContent!.includes(tsec.providers.errors.oidc_issuer_invalid), 'issuer invalid')
  })

  it('a provider that cannot be reached is stored switched off, and the person is told', async () => {
    await openProviders()
    await openCustom()
    await type(inputIn(tsec.providers.slug), 'dead')
    await type(inputIn(tsec.providers.name), 'Dead')
    await type(inputIn(tsec.providers.oidc.issuer), 'https://unreachable.example')
    await type(inputIn(tsec.providers.oidc.clientId), 'c')
    // The server could not reach it: it stores the provider off, with the reason.
    const dead = addProvider(
      structuredClone(m!.fx.data),
      'dead',
      'Dead',
      { oidc: { issuer: 'https://unreachable.example', clientId: 'c' } },
      { enabled: false, status: { ok: false, checked: '2026-11-23T08:00:00Z', message: 'no route to host' } },
    )
    m!.fx.reply('POST', '/api/admin/providers', dead, { status: 201 })
    m!.fx.data.admin.providers.push(dead)
    await click(buttonWith(tsec.providers.create))
    await settle(() => listed().length === 1, 'stored')
    expect(listed()[0].textContent).toContain(tsec.providers.statusBad)
    // Left at its default, "enabled" is not asked for, so the server keeps it off.
    expect(JSON.parse(calls('POST', '/api/admin/providers')[0].body!)).not.toHaveProperty('enabled')
    expect(listed()[0].textContent).toContain(tsec.providers.disabled)
  })

  it('switching one off and fetching again are single calls', async () => {
    await openProviders({ providers: [company] })
    await settle(() => listed().length === 1, 'the list')
    await click(listed()[0].querySelector('[role="switch"]'))
    await settle(() => calls('PATCH', '/api/admin/providers/company').length === 1, 'patched')
    expect(JSON.parse(calls('PATCH', '/api/admin/providers/company')[0].body!)).toEqual({ enabled: false })
    await click(byLabel(tsec.providers.refreshFor('Company SSO')))
    await settle(() => calls('POST', '/api/admin/providers/company/check').length === 1, 'refreshed')
  })

  it('"Test sign-in" asks for the address and sends the browser there', async () => {
    await openProviders({ providers: [company] })
    await settle(() => listed().length === 1, 'the list')
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    await click(byLabel(tsec.providers.testFor('Company SSO')))
    await settle(() => assign.mock.calls.length === 1, 'the redirect')
    expect(calls('POST', '/api/admin/providers/company/test')).toHaveLength(1)
    expect(assign.mock.calls[0][0]).toBe('/admin/security/providers?provider_test=company')
  })

  it('coming back from a test sign-in shows what the provider sent, once, and clears the address', async () => {
    await openAt('/admin/security/providers?provider_test=company', {
      providers: [company],
      setup: (fx) => {
        fx.data.admin.providerTests.company = {
          subject: 'sub-42',
          email: 'tester@example.test',
          emailTrusted: false,
          name: 'Test Person',
          unresolved: [],
          at: '2026-11-26T08:00:00Z',
        }
      },
    })
    await settle(() => text().includes(tsec.providers.testTitle), 'the result')
    await settle(() => text().includes('sub-42'), 'the subject')
    expect(text()).toContain(`tester@example.test (${tsec.providers.testUnverified})`)
    expect(text()).toContain('Test Person')
    expect(calls('GET', '/api/admin/providers/company/test')).toHaveLength(1)
    await settle(() => !locationText().includes('provider_test'), 'the address is clean')
  })

  it('coming back from a failed test sign-in says why', async () => {
    await openAt('/admin/security/providers?sso_error=saml_no_email', { providers: [company] })
    await settle(() => text().includes(tsec.providers.testTitle), 'the dialog')
    expect(text()).toContain(ssoErrorMessage('saml_no_email'))
    expect(calls('GET', '/api/admin/providers/company/test')).toHaveLength(0)
  })

  it("deleting asks first; a provider that is somebody's only way in asks again, and then force-deletes", async () => {
    // Somebody's only way in is this provider (single sign-on made the account): the server refuses once, with the count.
    await openProviders({
      providers: [company],
      setup: (fx) =>
        fx.fail('DELETE', '/api/admin/providers/company', 409, { code: 'provider_in_use', accounts: 1 }, { times: 1 }),
    })
    await settle(() => listed().length === 1, 'the list')
    await click(byLabel(tsec.providers.deleteFor('Company SSO')))
    await settle(() => text().includes(tsec.providers.deleteTitle('Company SSO')), 'the first question')
    await click([...dialog().querySelectorAll('button')].find((b) => b.textContent === tsec.providers.deleteConfirm))
    await settle(() => text().includes(tsec.providers.deleteInUseTitle('Company SSO')), 'the second question')
    expect(text()).toContain(tsec.providers.deleteInUse(1))
    await click([...dialog().querySelectorAll('button')].find((b) => b.textContent === tsec.providers.deleteForce))
    await settle(() => listed().length === 0, 'deleted')
    expect(calls('DELETE', '/api/admin/providers/company?force=1')).toHaveLength(1)
  })

  it('shows the audit log, filters it by kind and loads more', async () => {
    // 60 rows of one kind, so there is a second page.
    await openAt('/admin/audit', {
      providers: [company],
      data: (d) => {
        for (let i = 0; i < 60; i++)
          d.admin.audit.push({
            id: `A1${String(i).padStart(7, '0')}`,
            at: '2026-11-20T08:00:00Z',
            kind: 'setting_changed',
            category: 'admin',
            capacity: 'site_admin',
            actor: d.auth.users[0].id,
            user: null,
            username: null,
            ip: '203.0.113.7',
            sensitive: true,
            detail: { key: 'signin.perMinute' },
          })
      },
    })
    await settle(() => q('[data-chip="kind"]') !== null, 'the audit log')
    await click(q(`button[aria-label="${tsec.audit.refresh}"]`))
    await settle(
      () => document.querySelectorAll('[data-slot="audit-rows"] tr[data-audit]').length === 50,
      'the first page',
    )
    await click(buttonWith(tsec.audit.loadMore))
    await settle(
      () => document.querySelectorAll('[data-slot="audit-rows"] tr[data-audit]').length > 50,
      'the next page',
    )
    expect(calls('GET', '/api/admin/audit').some((r) => r.url.includes('cursor='))).toBe(true)
    await chooseChip('kind', tsec.audit.kinds.provider_created)
    await settle(() => calls('GET', '/api/admin/audit?kind=provider_created').length > 0, 'the filter')
  })
})
