import { describe, expect, it } from 'vitest'
import { apiErrorsEn as apiEn } from './apiErrors/en-US'
import { apiErrorsZhCN as apiZh } from './apiErrors/zh-CN'
import { siteStorageEn as siteEn } from './siteStorage/en-US'
import { siteStorageZhCN as siteZh } from './siteStorage/zh-CN'
import type { tenantsEn } from './tenants/en-US'
import type { tenantsZhCN } from './tenants/zh-CN'

// The console calls what the code and the API name a "tenant" an organization (组织): one word on every page. This walks
// every message in both languages (a message that is a function is called with sample values, each branch it can) and
// fails on 租户 in Chinese, or on "tenant" in English. English is US English (docs/api.md, "Languages"), so it also fails on
// a British form: "organisation", "colour", "favourite", "cancelled" and the like. Keys and code are not looked at here,
// only what a person reads; the last block of this file looks for the British forms in the source too.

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
    text: /「租户 URL」|“租户 URL”|tenant URL/g,
    why: "the name of a field in Microsoft Entra ID's provisioning form, which the administrator has to find there",
  },
  {
    path: /\.icon$/,
    text: /colour(?= color)/g,
    why: 'search words match either spelling: a person may type the British one',
  },
  {
    path: /^security\./,
    text: /Entra 租户|签发令牌的租户|Entra tenant|the tenant that issued it/g,
    why: 'a Microsoft Entra tenant (a Microsoft directory), not a PetalBook organization',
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

// The British forms, in one place: the -ise words by their stem and ending (so that "organism" or "optimistic" pass), the
// other spellings by word. The Go guard (internal/spelling) keeps the same list for the strings of Core's Go code.
const IZ =
  'organ|recogn|normal|summar|author|apolog|minim|priorit|custom|optim|final|initial|serial|synchron|local|visual|sanit|util|real|emphas|capital|token|memo'
const british = new RegExp(
  `(?:${IZ})is(?:e|ed|es|ing|ation|ations|er|ers|able)\\b|` +
    'colour|favour|honour|neighbour|behaviour|cancelled|cancelling|labelled|labelling|modelled|travell|' +
    'licence|judgement|artefact|defence|catalogue|\\bgrey|whilst|amongst|programme|\\benrol\\b|\\bfulfil\\b|' +
    '\\banalys(?:e|ed|es|ing|er|ers)\\b|dialled|signalled|learnt|enrolment|fulfilment|\\bmetres?\\b',
  'i',
)
// "centre" apart: it is looked for with its case, so that "emptyRecentReadOnly" is not one.
const isBritish = (text: string) => british.test(text) || /\b[Cc]entre|[a-z]Centre/.test(text)
// What the English messages must not say: the console's old word, and a British spelling.
const enBad = (text: string) => enWord.test(text) || isBritish(text)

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
        if (!(lang === 'en-US' ? enBad : zhWord.test.bind(zhWord))(own)) continue
        const ok = allowed.findIndex((a) => a.path.test(path) && own.replace(a.text, '') !== own)
        const rest = ok >= 0 ? own.replace(allowed[ok].text, '') : own
        if (ok >= 0) used.add(ok)
        if (!(lang === 'en-US' ? enBad : zhWord.test.bind(zhWord))(rest)) continue
        out.push(`${path}: ${own}`)
      }
    }
  }
  return [...new Set(out)]
}

describe('the word for an organization', () => {
  it('walks every module, and sees into nested messages and the branches of a function', () => {
    expect(Object.keys(modules).length).toBeGreaterThan(40)
    const sample = {
      a: { b: (k: string) => (k === 'tenant' ? '某个租户' : '组织') },
      c: (name: string) => `Join ${name}`,
      d: 'Organisations',
      e: 'Colorful organizations and an optimistic organism',
    }
    const seen = [...texts(sample, 'x')].map(([path, text, arg]) => `${path}: ${arg ? text.split(arg).join('') : text}`)
    expect(seen.some((t) => t === 'x.a.b: 某个租户')).toBe(true)
    expect(seen.filter((t) => t.startsWith('x.c') && /tenant/i.test(t))).toEqual([])
    expect(seen.filter(enBad)).toEqual(['x.d: Organisations'])
  })
  it('sees every British form it is meant to, and none of the US ones', () => {
    for (const w of 'organisation colour favourite authorise cancelled cancelling centre centred recognised normalised labelled licence behaviour summarised analyse analysed capitalise tokenised memoised dialled signalled learnt enrolment fulfilment two-metres optimised customised prioritised minimised apologised finalised utilised initialised serialised'.split(
      ' ',
    ))
      expect(isBritish(w), w).toBe(true)
    for (const w of 'organization color favorite authorize canceled cancellation canceling center centered recognized normalized labeled license behavior summarized analyze analysis capitalize tokenized dialed signaled learned enrollment fulfillment meter metered optimized organism optimistic promise otherwise emptyRecentReadOnly'.split(
      ' ',
    ))
      expect(isBritish(w), w).toBe(false)
  })
  it('is 组织 in every Chinese message, never 租户', () => {
    expect(offenders('zh-CN')).toEqual([])
  })
  it('is "organization" in every English message, never "tenant", and no English message has a British spelling', () => {
    expect(offenders('en-US')).toEqual([])
  })
  it('is the same in the feature names and the error and notice lists', () => {
    for (const [file, src] of Object.entries(raw)) {
      // Only the words: a key such as 'features.tenantAudit' is the server's name.
      const words = [...src.matchAll(/:\s*(['"`])((?:(?!\1).)*)\1/g)].map((m) => m[2])
      expect(
        words.filter((w) => zhWord.test(w) || enBad(w)),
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
describe('what the organization messages say', () => {
  const zh = (modules['./tenants/zh-CN.ts'] as { tenantsZhCN: typeof tenantsZhCN }).tenantsZhCN
  const en = (modules['./tenants/en-US.ts'] as { tenantsEn: typeof tenantsEn }).tenantsEn

  it('deleting names every condition (the recycle bin too) and the way to keep the content, with no version', () => {
    // docs/api.md, "The recycle bin": an organization is not deleted while an item of the bin is held for it; "Moving
    // spaces and organizations": spaces move and organizations merge.
    expect(zh.list.deleteHelp).toContain('回收站')
    expect(zh.list.deleteHelp).toMatch(/迁移/)
    expect(zh.list.deleteHelp).toMatch(/合并/)
    expect(en.list.deleteHelp).toMatch(/recycle bin/)
    expect(en.list.deleteHelp).toMatch(/move its spaces/)
    expect(en.list.deleteHelp).toMatch(/merge/)
    for (const s of [zh.list.deleteHelp, en.list.deleteHelp]) expect(s).not.toMatch(/\b\d+\.\d+\b/)
  })

  it('making an administrator in the default organization asks whether they are a site administrator, nothing more', () => {
    // siteAdmin: false makes an administrator of the default organization only, not of the whole server.
    expect(apiZh.site_admin_explicit).toContain('是否为站点管理员')
    expect(apiZh.site_admin_explicit).not.toContain('整个服务器的管理员')
    expect(apiEn.site_admin_explicit).toMatch(/whether they are a site administrator/)
    expect(apiEn.site_admin_explicit).not.toMatch(/administrator of the whole server/)
  })

  it('site storage tells a GitHub organization from an organization on this site', () => {
    for (const s of [siteZh.intro, siteZh.installationHelp, siteZh.errors.not_site]) {
      // Every 组织 is either a GitHub one or one on this site.
      expect(s.replace(/GitHub 组织|本站点上的?(任何|所有|某个)?组织/g, ''), s).not.toContain('组织')
    }
    for (const s of [siteEn.intro, siteEn.installationHelp, siteEn.errors.not_site]) {
      expect(s.replace(/GitHub organization|organizations? on this site/g, ''), s).not.toMatch(/organization/)
    }
  })

  it('names the switch by its title', () => {
    expect(zh.tenancy.title).toBe('多个组织')
    expect(en.tenancy.title).toBe('Multiple organizations')
    for (const s of [zh.settings.errors.needs_tenancy, zh.settings.helps['features.orgCreation'], apiZh.needs_tenancy])
      expect(s).toContain('「多个组织」开关')
    for (const s of [en.settings.errors.needs_tenancy, en.settings.helps['features.orgCreation'], apiEn.needs_tenancy])
      expect(s).toContain('the "Multiple organizations" switch')
    for (const s of [JSON.stringify(zh), JSON.stringify(apiZh)]) expect(s).not.toContain('多组织')
    expect(JSON.stringify(en)).not.toMatch(/the organizations switch/)
  })
})

// The whole web source (code, comments, fixtures, styles) is US English too, so that a search for "colour" or
// "organisation" finds only what is meant: the names the server still sends. Each of those has its entry below, with why;
// an entry that matches nothing fails, and only the allowed text is let through, not the rest of its line. They are
// renamed with the server, in the server piece (docs/api.md, "Languages").
describe('the source of the web app has no British spelling', () => {
  // Every text file of the source, read as it is, by its path from web/ (the test itself is skipped below).
  const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx,css,json,md}', '/dev/**/*.ts'], {
    query: '?raw',
    import: 'default',
    eager: true,
  })
  // Files that are not ours to respell, each with why.
  const skipped: { file: RegExp; why: string }[] = [
    { file: /^src\/i18n\/orgWord\.test\.ts$/, why: 'this file spells the forms it looks for' },
    {
      file: /^src\/lib\/icons\/iconTags\.json$/,
      why: 'search words of the Lucide icons, British forms included on purpose, so that either spelling finds an icon',
    },
    {
      file: /^src\/api\/generated\/registries\.json$/,
      why: "generated from the server's registries; its texts change when the server does",
    },
    {
      file: /^src\/api\/fixtures\/recorded\/shapes\.json$/,
      why: "recorded from the server: the avatar's colour field",
    },
  ]
  const allowed: { file: RegExp; line?: RegExp; text: RegExp; why: string }[] = [
    {
      file: /^src\/i18n\/en-US\.ts$/,
      line: /emoji colour color/,
      text: /colour(?= color)/g,
      why: 'search words match either spelling, as iconTags.json does',
    },
    {
      file: /./,
      text: /labelledby/gi,
      why: 'aria-labelledby is the name of a web-platform attribute',
    },
    {
      file: /./,
      text: /join_cancelled/g,
      why: 'the name of an audit kind, which the server sends',
    },
    {
      file: /^src\/(api|components\/(admin|feedback|moderation|notifications))\//,
      text: /(['"`])organisation\1|to=organisation/g,
      why: "the `to` of a feedback or a report (`organisation` or `site`) is the server's value until the server piece renames it",
    },
    {
      file: /^src\/(api|components\/(admin|settings))\//,
      text: /(['"`])cancelled\1/g,
      why: "a job's and a join request's state is the server's value `cancelled` until the server piece renames it",
    },
    {
      file: /^src\/(components\/admin\/(JoinRequests|JobsPanel)\.tsx|i18n\/(domains|manage|siteStorage|systemStatus)\/(en-US|zh-CN|zh-TW)\.ts)$/,
      text: /\bcancelled(?=: )/g,
      why: "a table that is read by the state of a join request or a job (its tone, its label) has the server's `cancelled` as a key",
    },
    {
      file: /^src\/api\/(types|ownMoves|ownMoves\.test|fixtures\/data\/ownMoves)\.tsx?$/,
      text: /\bcancelled(?=:)|(?<=\bs\.)cancelled\b/g,
      why: "the count of the canceled moves is the server's field `cancelled`",
    },
    {
      file: /^src\/components\/ownmoves\//,
      text: /(?<=\bsummary\.)cancelled\b|\bcancelled(?=: 0\b)/g,
      why: "the count of the canceled moves is the server's field `cancelled`",
    },
    {
      file: /^src\/(api|components\/people|lib|components\/settings)\//,
      line: /initials|\.colour\b/,
      text: /\bcolour\b/g,
      why: 'an avatar without a picture is `{ initials, colour }` on the wire; renamed with the server',
    },
  ]
  const used = new Set<number>()

  function offenders() {
    const out: string[] = []
    let n = 0
    for (const [path, text] of Object.entries(sources)) {
      const rel = path.slice(1)
      if (skipped.some((s) => s.file.test(rel))) continue
      n++
      text.split('\n').forEach((line, i) => {
        if (!isBritish(line)) return
        let rest = line
        allowed.forEach((a, k) => {
          if (!a.file.test(rel) || (a.line && !a.line.test(line))) return
          const next = rest.replace(a.text, '')
          if (next !== rest) used.add(k)
          rest = next
        })
        if (isBritish(rest)) out.push(`${rel}:${i + 1}: ${line.trim().slice(0, 140)}`)
      })
    }
    expect(n).toBeGreaterThan(500)
    return out
  }

  it('finds none outside the names the server still sends', () => {
    expect(offenders()).toEqual([])
  })
  it('allows only places that still need it', () => {
    offenders()
    expect(allowed.filter((_, k) => !used.has(k)).map((a) => a.why)).toEqual([])
  })
})
