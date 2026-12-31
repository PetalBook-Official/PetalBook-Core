import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { decideLanguage, languages, LANG_KEY } from './index'
import { en } from './en-US'
import { zhCN } from './zh-CN'
import { adminEn } from './admin/en-US'
import { adminZhCN } from './admin/zh-CN'
import { consoleEn } from './console/en-US'
import { consoleZhCN } from './console/zh-CN'
import { propsEn } from './props/en-US'
import { propsZhCN } from './props/zh-CN'
import { boardsEn } from './boards/en-US'
import { bulkEn } from './bulk/en-US'
import { bulkZhCN } from './bulk/zh-CN'
import { boardsZhCN } from './boards/zh-CN'
import { calendarEn } from './calendar/en-US'
import { calendarZhCN } from './calendar/zh-CN'
import { githubEn } from './github/en-US'
import { githubZhCN } from './github/zh-CN'
import { forgeEn } from './forge/en-US'
import { forgeZhCN } from './forge/zh-CN'
import { homeEn } from './home/en-US'
import { homeZhCN } from './home/zh-CN'
import { tokensEn } from './tokens/en-US'
import { tokensZhCN } from './tokens/zh-CN'
import { storageEn } from './storage/en-US'
import { storageZhCN } from './storage/zh-CN'
import { oauthEn } from './oauth/en-US'
import { oauthZhCN } from './oauth/zh-CN'

describe('decideLanguage', () => {
  it('uses a saved choice over the browser', () => {
    expect(decideLanguage('en-US', ['zh-CN'])).toBe('en-US')
    expect(decideLanguage('zh-CN', ['en-US'])).toBe('zh-CN')
  })
  it('reads an old or loose saved value as the registry tag', () => {
    expect(decideLanguage('en', ['zh-CN'])).toBe('en-US')
    expect(decideLanguage('EN', ['zh-CN'])).toBe('en-US')
    expect(decideLanguage('zh_CN', ['en-US'])).toBe('zh-CN')
    expect(decideLanguage('zh-Hant', ['en-US'])).toBe('zh-TW')
  })
  it('keeps a region of the registry that has no texts of its own', () => {
    expect(decideLanguage('en-GB', [])).toBe('en-GB')
    expect(decideLanguage(null, ['en-GB', 'en'])).toBe('en-GB')
    expect(decideLanguage(null, ['zh-TW'])).toBe('zh-TW')
  })
  it('reads the browser languages as an Accept-Language list when nothing is saved: the first that is ours', () => {
    expect(decideLanguage(null, ['zh-CN'])).toBe('zh-CN')
    expect(decideLanguage(null, ['zh'])).toBe('zh-CN')
    expect(decideLanguage(null, ['zh-TW', 'en'])).toBe('zh-TW')
    expect(decideLanguage(null, ['en-US', 'zh-CN'])).toBe('en-US')
    expect(decideLanguage(null, ['fr', 'zh-CN', 'en'])).toBe('zh-CN')
    expect(decideLanguage(null, ['en-US', 'fr'])).toBe('en-US')
  })
  it('then takes the default the server reported, then en-US', () => {
    expect(decideLanguage(null, ['fr'], 'zh-CN')).toBe('zh-CN')
    expect(decideLanguage(null, [], 'zh_CN')).toBe('zh-CN')
    expect(decideLanguage(undefined, [], 'klingon')).toBe('en-US')
    expect(decideLanguage(undefined, [])).toBe('en-US')
    expect(decideLanguage(null, ['en-US'], 'zh-CN')).toBe('en-US')
  })
  it('ignores a stored value that is not one of ours', () => {
    expect(decideLanguage('fr', ['en-US'])).toBe('en-US')
    expect(decideLanguage('fr', ['zh-CN'])).toBe('zh-CN')
    expect(decideLanguage('', ['de'])).toBe('en-US')
  })
})

describe('the language in effect at load', () => {
  beforeEach(() => {
    vi.resetModules()
    localStorage.clear()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('is Chinese in tests when nothing is saved', async () => {
    const m = await import('./index')
    expect(m.lang).toBe('zh-CN')
    expect(m.content).toBe('zh-CN')
    expect(m.t.appName).toBe('PetalBook')
    expect(m.t.nav.recent).toBe('最近')
    expect(document.documentElement.lang).toBe('zh-CN')
  })
  it('follows the saved choice and marks the document', async () => {
    localStorage.setItem(LANG_KEY, 'en-US')
    const m = await import('./index')
    expect(m.lang).toBe('en-US')
    expect(m.t.nav.recent).toBe('Recent')
    expect(document.documentElement.lang).toBe('en-US')
  })
  it('reads an old saved `en` as en-US', async () => {
    localStorage.setItem(LANG_KEY, 'en')
    const m = await import('./index')
    expect(m.lang).toBe('en-US')
    expect(m.t.nav.recent).toBe('Recent')
  })
  it("keeps the person's own tag for formatting and the content tag for the texts and the page", async () => {
    localStorage.setItem(LANG_KEY, 'en-GB')
    const m = await import('./index')
    expect(m.lang).toBe('en-GB')
    expect(m.content).toBe('en-US')
    expect(m.t.nav.recent).toBe('Recent')
    expect(document.documentElement.lang).toBe('en-US')
    // The English texts format with the person's tag: British date order and no Oxford comma.
    expect(m.tagFor('en-US')).toBe('en-GB')
    expect(m.tagFor('zh-CN')).toBe('zh-CN')
    const { tenantsEn } = await import('./tenants/en-US')
    expect(tenantsEn.list.notEmpty({ users: 2, spaces: 1, groups: 3 })).toContain('2 users, 1 space and 3 groups')
  })
  it('uses the default the server reported when the browser says nothing of ours', async () => {
    vi.stubGlobal('navigator', { languages: [], language: '' })
    const m = await import('./current')
    expect(m.decideLanguage(null, [], 'zh-CN')).toBe('zh-CN')
    m.rememberDefaultLanguage('zh_CN')
    expect(localStorage.getItem('pb.lang.default')).toBe('zh-CN')
    m.rememberDefaultLanguage('klingon')
    expect(localStorage.getItem('pb.lang.default')).toBe('zh-CN')
  })
  it('ignores a bad saved value', async () => {
    localStorage.setItem(LANG_KEY, 'klingon')
    expect((await import('./index')).lang).toBe('zh-CN')
  })
  it('survives storage that throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    expect((await import('./index')).lang).toBe('zh-CN')
  })
  it('setLanguage saves a registry tag and reloads; when it cannot be saved nothing happens', async () => {
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    const m = await import('./index')
    expect(m.setLanguage('en-US')).toBe(true)
    expect(localStorage.getItem(LANG_KEY)).toBe('en-US')
    expect(reload).toHaveBeenCalledTimes(1)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    // A reload would only bring the same language back, and cost what the page held.
    expect(m.setLanguage('zh-CN')).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
  })
  it('setLanguage tells the server first, and a refusal changes nothing', async () => {
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    const m = await import('./index')
    const remote = vi.fn(() => Promise.reject(new Error('404')))
    expect(m.setLanguage('en-US', remote)).toBe(true)
    expect(remote).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem(LANG_KEY)).toBe('en-US')
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
  })
  // One load of the page each: what is decided is decided from what the last one left.
  async function load() {
    vi.resetModules()
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    return { m: await import('./index'), reload }
  }
  it("takes the account's language once, when the browser has no saved choice", async () => {
    const { m, reload } = await load()
    expect(m.adoptAccountLanguage('', 'ann')).toBe(false)
    expect(m.adoptAccountLanguage(undefined, 'ann')).toBe(false)
    expect(m.adoptAccountLanguage('klingon', 'ann')).toBe(false)
    // The page is Chinese: the account's own language is no change.
    expect(m.adoptAccountLanguage('zh-CN', 'ann')).toBe(false)
    expect(reload).not.toHaveBeenCalled()
    expect(m.adoptAccountLanguage('en', 'ann')).toBe(true)
    expect(localStorage.getItem(LANG_KEY)).toBe('en-US')
    expect(reload).toHaveBeenCalledTimes(1)
    const again = await load()
    expect(again.m.lang).toBe('en-US')
    expect(again.m.adoptAccountLanguage('en', 'ann')).toBe(false)
    expect(again.reload).not.toHaveBeenCalled()
  })
  it("takes the next account's language after one that was only taken from an account", async () => {
    expect((await load()).m.adoptAccountLanguage('en-US', 'ann')).toBe(true)
    const { m, reload } = await load()
    expect(m.adoptAccountLanguage('zh-CN', 'lin')).toBe(true)
    expect(localStorage.getItem(LANG_KEY)).toBe('zh-CN')
    expect(reload).toHaveBeenCalledTimes(1)
  })
  it('a language a person chose wins over their account, and is not the next person’s', async () => {
    expect((await load()).m.setLanguage('en-US', undefined, 'ann')).toBe(true)
    let { m } = await load()
    expect(m.adoptAccountLanguage('zh-CN', 'ann')).toBe(false)
    expect(m.lang).toBe('en-US')
    expect(m.adoptAccountLanguage('zh-CN', 'lin')).toBe(true)
    m = (await load()).m
    expect(m.lang).toBe('zh-CN')
    // An account of no known language says nothing: the page stays as it is.
    expect(m.adoptAccountLanguage('', 'max')).toBe(false)
  })
  it('a language chosen while nobody was signed in is that of who signs in next', async () => {
    expect((await load()).m.setLanguage('en-US')).toBe(true)
    const { m } = await load()
    expect(m.adoptAccountLanguage('zh-CN', 'lin')).toBe(false)
    expect(m.adoptAccountLanguage('zh-CN', 'lin')).toBe(false)
    expect(m.adoptAccountLanguage('zh-CN', 'ann')).toBe(true)
  })
  it('names each language in its own language', () => {
    expect(languages.map((l) => l.name)).toEqual(['English', '简体中文', '繁體中文'])
  })
})

// The compiler already refuses a missing or extra key in en-US.ts; this walks the
// values too, because a function in one language and text in the other is the
// kind of difference a type cast could hide.
describe('dictionaries', () => {
  // `lists`: arrays of sentences only have to be lists of text; each language has as many as it likes.
  const walk = (a: unknown, b: unknown, path: string, problems: string[], lists = false) => {
    const kind = (v: unknown) =>
      typeof v === 'function'
        ? 'function'
        : typeof v === 'string'
          ? 'string'
          : v !== null && typeof v === 'object'
            ? 'object'
            : typeof v
    if (kind(a) !== kind(b)) return void problems.push(`${path}: ${kind(a)} vs ${kind(b)}`)
    if (kind(a) === 'function') {
      if ((a as () => void).length !== (b as () => void).length)
        problems.push(`${path}: takes ${(a as () => void).length} vs ${(b as () => void).length} arguments`)
      return
    }
    if (lists && Array.isArray(a)) {
      if (!Array.isArray(b)) return void problems.push(`${path}: list vs not`)
      if (a.length === 0 || b.length === 0) problems.push(`${path}: an empty list`)
      if (![...a, ...b].every((x) => typeof x === 'string' && x.trim() !== '')) problems.push(`${path}: not all text`)
      return
    }
    if (kind(a) !== 'object') return
    const ka = Object.keys(a as object).sort()
    const kb = Object.keys(b as object).sort()
    for (const k of ka) if (!kb.includes(k)) problems.push(`${path}.${k}: missing in en`)
    for (const k of kb) if (!ka.includes(k)) problems.push(`${path}.${k}: extra in en`)
    for (const k of ka)
      if (kb.includes(k))
        walk((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`, problems, lists)
  }

  it('have the same keys, with functions where the other has functions', () => {
    const problems: string[] = []
    walk(zhCN, en, 't', problems)
    walk(adminZhCN, adminEn, 'admin', problems)
    walk(consoleZhCN, consoleEn, 'console', problems)
    walk(propsZhCN, propsEn, 'props', problems)
    walk(boardsZhCN, boardsEn, 'boards', problems)
    walk(bulkZhCN, bulkEn, 'bulk', problems)
    walk(calendarZhCN, calendarEn, 'calendar', problems)
    walk(githubZhCN, githubEn, 'github', problems)
    walk(forgeZhCN, forgeEn, 'forge', problems)
    walk(homeZhCN, homeEn, 'home', problems, true)
    walk(tokensZhCN, tokensEn, 'tokens', problems)
    walk(oauthZhCN, oauthEn, 'oauth', problems)
    walk(storageZhCN, storageEn, 'storage', problems)
    expect(problems).toEqual([])
  })
  it('English has no Chinese text in it', () => {
    const cjk = /[一-鿿]/
    const found: string[] = []
    const scan = (v: unknown, path: string) => {
      if (typeof v === 'string' && cjk.test(v)) found.push(path)
      else if (Array.isArray(v)) v.forEach((x, i) => scan(x, `${path}[${i}]`))
      else if (typeof v === 'function') {
        // Called with stand-in arguments; the one that takes a list gets a list.
        const args = Array.from({ length: v.length }, () =>
          path.endsWith('.list') && path.includes('fmt') ? ['x'] : 'x',
        )
        const out = (v as (...a: unknown[]) => unknown)(...args)
        if (typeof out === 'string' && cjk.test(out)) found.push(path)
      } else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) scan(x, `${path}.${k}`)
    }
    scan(en, 't')
    scan(adminEn, 'admin')
    scan(consoleEn, 'console')
    scan(propsEn, 'props')
    scan(boardsEn, 'boards')
    scan(bulkEn, 'bulk')
    scan(calendarEn, 'calendar')
    scan(githubEn, 'github')
    scan(forgeEn, 'forge')
    scan(homeEn, 'home')
    scan(tokensEn, 'tokens')
    scan(oauthEn, 'oauth')
    scan(storageEn, 'storage')
    expect(found).toEqual([])
  })
  it('the sentences of the greeting use only the placeholders the code fills, in both languages', () => {
    const known = new Set(['name', 'years', 'days', 'n', 'term'])
    const bad: string[] = []
    const scan = (v: unknown, path: string) => {
      if (typeof v === 'string') {
        for (const m of v.matchAll(/\{(\w+)\}/g)) if (!known.has(m[1])) bad.push(`${path}: {${m[1]}}`)
      } else if (Array.isArray(v)) v.forEach((x, i) => scan(x, `${path}[${i}]`))
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) scan(x, `${path}.${k}`)
    }
    scan(homeZhCN.greet, 'zh')
    scan(homeEn.greet, 'en')
    expect(bad).toEqual([])
    // Each situation that needs a number has it in every sentence of both languages.
    for (const g of [homeZhCN.greet, homeEn.greet]) {
      for (const s of g.situations.longAbsence) expect(s).toContain('{days}')
      for (const s of g.situations.manyToday) expect(s).toContain('{n}')
      for (const s of g.anniversary) expect(s).toContain('{years}')
      for (const s of g.termGreetings) expect(s).toContain('{term}')
    }
  })
  it('English plurals read correctly', () => {
    expect(en.list.allLoaded(1)).toBe('1 page')
    expect(en.list.allLoaded(3)).toBe('3 pages')
    expect(en.import.totals(1, 1)).toBe('1 page, 1 attachment')
    expect(en.import.totals(0, 2)).toBe('0 pages, 2 attachments')
    expect(en.auth.wait(1)).toBe('1 second')
    expect(en.auth.wait(120)).toBe('2 minutes')
  })
})
