// @vitest-environment jsdom
// A term typed in the other language leads to the very setting the page names.
import { describe, expect, it, vi } from 'vitest'

// The search of the site's administration as a page of that language has it.
async function found(lang: string, query: string) {
  localStorage.setItem('pb.lang', lang)
  vi.resetModules()
  const { build } = await import('@/components/admin/findIndex')
  const { navFor } = await import('@/components/admin/adminNav')
  const { adminPath } = await import('@/lib/urls')
  const { loadTexts } = await import('./texts')
  const { search } = await import('./match')
  await loadTexts()
  const entries = build({
    sections: navFor(true, false),
    path: (s, t) => adminPath(s, t, null),
    keys: [
      'quota.people',
      'quota.spacesPerPerson',
      'features.passkeys',
      'signin.maxFailures',
      'signin.maxAddressFailures',
    ],
  })
  return search(entries, query)
}

// The names of the two limits on failed sign-ins, in a language.
async function names(lang: string) {
  localStorage.setItem('pb.lang', lang)
  vi.resetModules()
  const { tt } = await import('@/i18n/tenants')
  return ['signin.maxFailures', 'signin.maxAddressFailures'].map((k) => tt.settings.names[k]!)
}

describe('a term of the other language', () => {
  it('leads to the passkeys on a Chinese page', async () => {
    for (const q of ['passkey', 'Passkeys']) expect((await found('zh-CN', q))[0]!.title, q).toContain('通行密钥')
  }, 60_000)

  it('leads to the quota on an English page', async () => {
    const titles = (await found('en-US', '配额')).map((e) => e.title)
    const { tt } = await import('@/i18n/tenants')
    expect(titles).toEqual(
      expect.arrayContaining(['quota.people', 'quota.spacesPerPerson'].map((k) => tt.settings.names[k]!)),
    )
  }, 60_000)

  it('leads to the limits of signing in', async () => {
    const titles = async (lang: string, q: string) => (await found(lang, q)).map((e) => e.title)
    expect(await titles('zh-CN', '失败上限')).toEqual(expect.arrayContaining(await names('zh-CN')))
    expect(await titles('en-US', 'failures')).toEqual(expect.arrayContaining(await names('en-US')))
  }, 60_000)

  it('keeps the list short', async () => {
    const { TERMS } = await import('@/i18n/find/terms')
    expect(new TextEncoder().encode(JSON.stringify(TERMS)).length).toBeLessThan(1024)
  })
})
