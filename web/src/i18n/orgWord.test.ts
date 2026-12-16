import { describe, expect, it } from 'vitest'

// The console calls what the code and the API name a "tenant" an organisation (组织): one word on every page. This walks
// every message in both languages (a message that is a function is called with sample values, each branch it can) and
// fails on 租户 in Chinese or "tenant" in English. Keys and code are not looked at, only what a person reads.

const modules = import.meta.glob<Record<string, unknown>>(['./*/en.ts', './*/zh-CN.ts', './en.ts', './zh-CN.ts'], {
  eager: true,
})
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
const enWord = /tenan(t|cy)/i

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

function offenders(lang: 'en' | 'zh-CN') {
  const out: string[] = []
  for (const [file, mod] of Object.entries(modules)) {
    if (!file.endsWith(`/${lang}.ts`)) continue
    const area = file === `./${lang}.ts` ? 'app' : file.split('/')[1]
    for (const v of Object.values(mod)) {
      for (const [path, text, arg] of texts(v, area)) {
        // A value passed in (a name, or the word a message branches on) is not the message's own word.
        const own = arg ? text.split(arg).join('') : text
        if (!(lang === 'en' ? enWord : zhWord).test(own)) continue
        const ok = allowed.findIndex((a) => a.path.test(path) && own.replace(a.text, '') !== own)
        const rest = ok >= 0 ? own.replace(allowed[ok].text, '') : own
        if (ok >= 0) used.add(ok)
        if (!(lang === 'en' ? enWord : zhWord).test(rest)) continue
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
    }
    const seen = [...texts(sample, 'x')].map(([path, text, arg]) => `${path}: ${arg ? text.split(arg).join('') : text}`)
    expect(seen.some((t) => t === 'x.a.b: 某个租户')).toBe(true)
    expect(seen.filter((t) => t.startsWith('x.c') && /tenant/i.test(t))).toEqual([])
  })
  it('is 组织 in every Chinese message, never 租户', () => {
    expect(offenders('zh-CN')).toEqual([])
  })
  it('is "organisation" in every English message, never "tenant"', () => {
    expect(offenders('en')).toEqual([])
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
    offenders('en')
    offenders('zh-CN')
    expect(allowed.filter((_, i) => !used.has(i)).map((a) => a.why)).toEqual([])
  })
})
