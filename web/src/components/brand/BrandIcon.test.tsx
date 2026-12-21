// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { BrandIcon, isBrand } from '@/components/brand/BrandIcon'
import { ProviderIcon } from '@/components/auth/ProviderIcon'
import { ProviderLinks, signInText } from '@/components/auth/ProviderButtons'
import { ts } from '@/i18n/signin'

const BRANDS = ['github', 'gitlab', 'gitea', 'forgejo', 'codeberg', 'google', 'microsoft', 'apple'] as const

let m: FxMounted | undefined
beforeAll(() => installDomShims())
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

describe('brand icons', () => {
  it('draws each brand from its provider type, in the text color, hidden from readers', async () => {
    m = await mount(
      <>
        {BRANDS.map((b) => (
          <BrandIcon key={b} type={b} />
        ))}
      </>,
      { entries: ['/'], fixtures: true },
    )
    await settle(() => document.querySelector('svg') !== null, 'the icons')
    for (const b of BRANDS) {
      const svg = document.querySelector(`svg[data-brand="${b}"]`)!
      expect(svg, b).not.toBeNull()
      expect(svg.getAttribute('aria-hidden')).toBe('true')
      expect(svg.getAttribute('fill')).toBe('currentColor')
      expect(svg.querySelectorAll('path')).toHaveLength(1)
      expect(svg.querySelector('path')!.getAttribute('d')!.length).toBeGreaterThan(20)
    }
    // Nothing is loaded from an address.
    expect(document.querySelector('img, image, use')).toBeNull()
  })

  it('draws a plain link mark for a type it does not know, and never reads inherited names', async () => {
    m = await mount(
      <>
        <BrandIcon type="bitbucket" />
        <BrandIcon type="constructor" />
      </>,
      { entries: ['/'], fixtures: true },
    )
    await settle(() => document.querySelector('svg') !== null, 'the icons')
    expect(document.querySelectorAll('svg[data-brand]')).toHaveLength(0)
    expect(document.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(2)
    expect(isBrand('toString')).toBe(false)
  })

  it('draws Google and Microsoft in their own colors only when asked', async () => {
    m = await mount(
      <>
        <BrandIcon type="google" color />
        <BrandIcon type="microsoft" color />
        <BrandIcon type="apple" color />
      </>,
      { entries: ['/'], fixtures: true },
    )
    await settle(() => document.querySelector('svg') !== null, 'the icons')
    expect(document.querySelectorAll('svg[data-brand="google"] path')).toHaveLength(4)
    expect(document.querySelectorAll('svg[data-brand="microsoft"] path')).toHaveLength(4)
    expect(document.querySelector('svg[data-brand="apple"]')!.getAttribute('fill')).toBe('currentColor')
  })

  it('picks a sign-in provider’s icon by its preset, and keeps the letter marks for the rest', async () => {
    m = await mount(
      <>
        {['google', 'microsoft', 'apple', 'github', 'gitlab', 'gitea', 'forgejo', 'codeberg'].map((b) => (
          <ProviderIcon key={b} icon={`preset:${b}`} />
        ))}
        <ProviderIcon icon="preset:okta" />
        <ProviderIcon icon="" />
      </>,
      { entries: ['/'], fixtures: true },
    )
    await settle(() => document.querySelector('svg') !== null, 'the icons')
    expect(document.querySelectorAll('svg[data-brand]')).toHaveLength(8)
    expect(document.querySelector('svg[data-icon="okta"]')).not.toBeNull()
  })

  it('shows the brand’s own wording on the Google, Microsoft and Apple buttons, and the name for others', async () => {
    const providers = [
      { slug: 'google', kind: 'oidc' as const, name: 'Google', icon: 'preset:google' },
      { slug: 'ms', kind: 'oidc' as const, name: 'Microsoft', icon: 'preset:microsoft' },
      { slug: 'apple', kind: 'oidc' as const, name: 'Apple', icon: 'preset:apple' },
      { slug: 'acme', kind: 'oidc' as const, name: 'Acme Entra', icon: 'preset:microsoft' },
    ]
    m = await mount(<ProviderLinks providers={providers} ret="/" />, { entries: ['/'], fixtures: true })
    await settle(() => document.querySelectorAll('a').length === 4, 'the buttons')
    const labels = [...document.querySelectorAll('a')].map((a) => a.getAttribute('aria-label'))
    expect(labels).toEqual([
      ts.login.withBrand.google,
      ts.login.withBrand.microsoft,
      ts.login.withBrand.apple,
      ts.login.withProvider('Acme Entra'),
    ])
    expect(ts.login.withBrand.google).toMatch(/Google/)
    // The mark is decorative: the text names the brand. It is in color for Google and Microsoft.
    for (const a of document.querySelectorAll('a'))
      expect(a.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true')
    expect(document.querySelector('a svg[data-brand="google"][data-color]')).not.toBeNull()
    expect(document.querySelector('a svg[data-brand="microsoft"][data-color]')).not.toBeNull()
    // The tile shows the short name under the mark, and is tall enough for a finger.
    expect([...document.querySelectorAll('a')].map((a) => a.textContent)).toEqual([
      'Google',
      'Microsoft',
      'Apple',
      'Acme Entra',
    ])
    for (const a of document.querySelectorAll('a')) expect(a.className).toMatch(/min-h-\[4\.5rem\]/)
    expect(signInText({ name: 'GOOGLE', icon: 'preset:google' })).toBe(ts.login.withBrand.google)
    expect(signInText({ name: 'Google', icon: '' })).toBe(ts.login.withProvider('Google'))
  })
})
