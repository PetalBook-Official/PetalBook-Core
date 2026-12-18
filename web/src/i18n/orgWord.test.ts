import { describe, expect, it } from 'vitest'
import { apiErrorsEn as apiEn } from './apiErrors/en-US'
import { apiErrorsZhCN as apiZh } from './apiErrors/zh-CN'
import { siteStorageEn as siteEn } from './siteStorage/en-US'
import { siteStorageZhCN as siteZh } from './siteStorage/zh-CN'
import type { tenantsEn } from './tenants/en-US'
import type { tenantsZhCN } from './tenants/zh-CN'

// The console calls what the code and the API name a "tenant" an organisation (组织): one word on every page. This walks
// every message in both languages (a message that is a function is called with sample values, each branch it can) and
// fails on 租户 in Chinese, or on "tenant" or the American "organization" in English. Keys and code are not looked at, only what a person reads.

const modules = import.meta.glob<Record<string, unknown>>(
  ['./*/en-US.ts', './*/zh-CN.ts', './en-US.ts', './zh-CN.ts'],
  {
    eager: true,
  },
)
const raw = import.meta.glob<string>(['./featureNames.ts', './*.json'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

// The places that must keep the word, each with why. Matched against the message's path and the text it says; an entry
// that no longer matches anything fails too, and only the allowed phrase is let through, not the rest of the message, so the list cannot outlive its reason.
const allowed: { path: RegExp; text: RegExp; why: string }[] = [
  {
    path: /^(scim\.endpoint\.help|setup\..*\.body)$/,
    text: /“租户 URL”|tenant URL/g,
    why: "the name of a field in Microsoft Entra ID's provisioning form, which the administrator has to find there",
  },
  {
    path: /^security\./,
    text: /Entra 租户|签发令牌的租户|Entra tenant|the tenant that issued it/g,
    why: 'a Microsoft Entra tenant (a Microsoft directory), not a PetalBook organisation',
  },
  {
    path: /^tenants\.settings\.helps\.captcha\.contexts$/,
    text: /\(\?tenant=\)/g,
    why: 'the URL parameter a form is opened with, which the administrator may need to type',
  },
]
const used = new Set<number>()

const zhWord = /租户/
const enWord = /tenan(t|cy)|organiz/i

// Sample values for a message's parameters: plain ones, numbers, and the words a message branches on. A Proxy stands
// in for an object parameter and answers every property with the same word.
const word = (w: string) =>
  new Proxy({}, { get: (_t, k) => (typeof k === 'symbol' ? undefined : k === 'toString' ? () => w : w) })
const argSets: unknown[] = ['⟦x⟧', 1, 2, 'site', 'default', 'tenant', word('tenant'), word('site')]

function* texts(v: unknown, path: string): Generator<[string, string, string | undefined]> {
  if (typeof v === 'string') yield [path, v, undefined]
  else if (typeof v === 'function') {
    for (const a of argSets) {
      let out: unknown
      try {
        out = (v as (...x: unknown[]) => unknown)(a, a, a, a, a)
      } catch {
        continue
      }
      if (typeof out === 'string')
        yield [path, out, typeof a === 'string' ? a : a && typeof a === 'object' ? 'tenant' : undefined]
    }
  } else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) yield* texts(x, path ? `${path}.${k}` : k)
  }
}

function offenders(lang: 'en-US' | 'zh-CN') {
  const out: string[] = []
  for (const [file, mod] of Object.entries(modules)) {
    if (!file.endsWith(`/${lang}.ts`)) continue
    const area = file === `./${lang}.ts` ? 'app' : file.split('/')[1]
    for (const v of Object.values(mod)) {
      for (const [path, text, arg] of texts(v, area)) {
        // A value passed in (a name, or the word a message branches on) is not the message's own word.
        const own = arg ? text.split(arg).join('') : text
        if (!(lang === 'en-US' ? enWord : zhWord).test(own)) continue
        const ok = allowed.findIndex((a) => a.path.test(path) && own.replace(a.text, '') !== own)
        const rest = ok >= 0 ? own.replace(allowed[ok].text, '') : own
        if (ok >= 0) used.add(ok)
        if (!(lang === 'en-US' ? enWord : zhWord).test(rest)) continue
        out.push(`${path}: ${own}`)
      }
    }
  }
  return [...new Set(out)]
}

describe('the word for an organisation', () => {
  it('walks every module, and sees into nested messages and the branches of a function', () => {
    expect(Object.keys(modules).length).toBeGreaterThan(40)
    const sample = {
      a: { b: (k: string) => (k === 'tenant' ? '某个租户' : '组织') },
      c: (name: string) => `Join ${name}`,
      d: 'Organizations',
    }
    const seen = [...texts(sample, 'x')].map(([path, text, arg]) => `${path}: ${arg ? text.split(arg).join('') : text}`)
    expect(seen.some((t) => t === 'x.a.b: 某个租户')).toBe(true)
    expect(seen.filter((t) => t.startsWith('x.c') && /tenant/i.test(t))).toEqual([])
    expect(seen.filter((t) => enWord.test(t))).toEqual(['x.d: Organizations'])
  })
  it('is 组织 in every Chinese message, never 租户', () => {
    expect(offenders('zh-CN')).toEqual([])
  })
  it('is "organisation" in every English message, never "tenant" nor the American spelling', () => {
    expect(offenders('en-US')).toEqual([])
  })
  it('is the same in the feature names and the error and notice lists', () => {
    for (const [file, src] of Object.entries(raw)) {
      // Only the words: a key such as 'features.tenantAudit' is the server's name.
      const words = [...src.matchAll(/:\s*(['"`])((?:(?!\1).)*)\1/g)].map((m) => m[2])
      expect(
        words.filter((w) => zhWord.test(w) || enWord.test(w)),
        file,
      ).toEqual([])
    }
  })
  it('allows only places that still need it', () => {
    offenders('en-US')
    offenders('zh-CN')
    expect(allowed.filter((_, i) => !used.has(i)).map((a) => a.why)).toEqual([])
  })
})

// What some of these messages say has to be true of the server (docs/api.md), and say it in the console's own words.
describe('what the organisation messages say', () => {
  const zh = (modules['./tenants/zh-CN.ts'] as { tenantsZhCN: typeof tenantsZhCN }).tenantsZhCN
  const en = (modules['./tenants/en-US.ts'] as { tenantsEn: typeof tenantsEn }).tenantsEn

  it('deleting names every condition (the recycle bin too) and the way to keep the content, with no version', () => {
    // docs/api.md, "The recycle bin": an organisation is not deleted while an item of the bin is held for it; "Moving
    // spaces and organisations": spaces move and organisations merge.
    expect(zh.list.deleteHelp).toContain('回收站')
    expect(zh.list.deleteHelp).toMatch(/迁移/)
    expect(zh.list.deleteHelp).toMatch(/合并/)
    expect(en.list.deleteHelp).toMatch(/recycle bin/)
    expect(en.list.deleteHelp).toMatch(/move its spaces/)
    expect(en.list.deleteHelp).toMatch(/merge/)
    for (const s of [zh.list.deleteHelp, en.list.deleteHelp]) expect(s).not.toMatch(/\b\d+\.\d+\b/)
  })

  it('making an administrator in the default organisation asks whether they are a site administrator, nothing more', () => {
    // siteAdmin: false makes an administrator of the default organisation only, not of the whole server.
    expect(apiZh.site_admin_explicit).toContain('是否为站点管理员')
    expect(apiZh.site_admin_explicit).not.toContain('整个服务器的管理员')
    expect(apiEn.site_admin_explicit).toMatch(/whether they are a site administrator/)
    expect(apiEn.site_admin_explicit).not.toMatch(/administrator of the whole server/)
  })

  it('site storage tells a GitHub organisation from an organisation on this site', () => {
    for (const s of [siteZh.intro, siteZh.installationHelp, siteZh.errors.not_site]) {
      // Every 组织 is either a GitHub one or one on this site.
      expect(s.replace(/GitHub 组织|本站点上的?(任何|所有|某个)?组织/g, ''), s).not.toContain('组织')
    }
    for (const s of [siteEn.intro, siteEn.installationHelp, siteEn.errors.not_site]) {
      expect(s.replace(/GitHub organisation|organisations? on this site/g, ''), s).not.toMatch(/organisation/)
    }
  })

  it('names the switch by its title', () => {
    expect(zh.tenancy.title).toBe('多个组织')
    expect(en.tenancy.title).toBe('Multiple organisations')
    for (const s of [zh.settings.errors.needs_tenancy, zh.settings.helps['features.orgCreation'], apiZh.needs_tenancy])
      expect(s).toContain('「多个组织」开关')
    for (const s of [en.settings.errors.needs_tenancy, en.settings.helps['features.orgCreation'], apiEn.needs_tenancy])
      expect(s).toContain('the "Multiple organisations" switch')
    for (const s of [JSON.stringify(zh), JSON.stringify(apiZh)]) expect(s).not.toContain('多组织')
    expect(JSON.stringify(en)).not.toMatch(/the organisations switch/)
  })
})
