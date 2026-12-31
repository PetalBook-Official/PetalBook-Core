// The language in effect. It is decided once, when the page loads: a choice saved in this browser, else the
// browser's own languages, else the default the server reported. Switching saves the choice and reloads the page, so
// nothing has to re-render in place and `t` can be a plain import everywhere. The dictionaries import this file (for
// the person's own tag, which formats dates and numbers), and index.ts imports the dictionaries.

import {
  DEFAULT_LANGUAGE,
  contentOf,
  offered,
  resolveAcceptLanguage,
  resolveLanguage,
  type Content,
  type Language,
} from './languages.ts'
import { lastingStorage, whenNoted } from '@/lib/lastingStorage'
import { inDevicePlace } from '../lib/shell.ts'
import { onDevice } from './onDevice.ts'

export type { Content }

// A language of the registry, as the person has it: `en-GB` is one, though its texts are those of `en-US`.
export type Lang = Language

// The languages a picker lists, each named in its own language, so it can be found by someone who cannot read the
// current one: the tags with content.
export const languages: readonly { code: Content; name: string }[] = offered().map((l) => ({
  code: l.tag as Content,
  name: l.name,
}))

export const LANG_KEY = 'pb.lang'
// Whose choice it is: a person's id; '' or none, of who signs in next; OF_ACCOUNT, nobody's: it was their account's.
export const LANG_OF_KEY = 'pb.lang.of'
const OF_ACCOUNT = '*'
// The default language the last GET /api/session reported.
export const DEFAULT_LANG_KEY = 'pb.lang.default'

// The choice among the texts of the content tags. A table that lacks one of them does not compile, so adding a
// language makes every place that has words in languages show up.
export type ByContent<T> = Record<Content, T>

// A saved choice wins when it reads as a language of ours (an old `en` is `en-US`); anything else (missing, a value
// from another version, garbage) is ignored. Without one, the browser's languages, read as an Accept-Language list,
// then the default language the server last reported, then en-US.
export function decideLanguage(
  stored: string | null | undefined,
  browser: readonly string[],
  serverDefault?: string | null,
): Lang {
  return (
    resolveLanguage(stored) ||
    resolveAcceptLanguage(browser.join(',')) ||
    resolveLanguage(serverDefault) ||
    DEFAULT_LANGUAGE
  )
}

function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function browserLanguages(): readonly string[] {
  // Tests run in Chinese so their expectations do not depend on the machine.
  if ((import.meta as { env?: { MODE?: string } }).env?.MODE === 'test') return ['zh-CN']
  try {
    if (navigator.languages?.length) return navigator.languages
    return navigator.language ? [navigator.language] : []
  } catch {
    return []
  }
}

// Whether this browser has a choice saved.
const hasChoice = () => resolveLanguage(readStorage(LANG_KEY)) !== ''

// The default language in effect: the one the server last reported, else en-US.
export const defaultLanguage: Lang = resolveLanguage(readStorage(DEFAULT_LANG_KEY)) || DEFAULT_LANGUAGE

// The person's own language, a registry tag: dates, numbers and lists are formatted with it (`en-GB` writes
// 17 December 2026), and it is what the server is told. `content` is the tag whose texts the page reads.
export const lang: Lang = decideLanguage(readStorage(LANG_KEY), browserLanguages(), readStorage(DEFAULT_LANG_KEY))
export const content: Content = contentOf(lang)

/** Whether the storage says another language by now: an app puts back what it had lost after this was read. */
export const isOtherLanguage = (): boolean =>
  decideLanguage(readStorage(LANG_KEY), browserLanguages(), readStorage(DEFAULT_LANG_KEY)) !== lang

// The texts say "this computer" where they were written for one: only a phone's local place needs other words.
// (Outside a browser, the fixture server in Node, there is no shell to ask.)
const local = typeof window !== 'undefined' && inDevicePlace()

// Picks the one of the texts (or anything else that differs by language) that is the page's. Where those of zh-TW did not
// come (zhTW.ts) they are the Simplified ones.
export const pick = <T>(by: ByContent<T>): T => {
  const own = by[content] ?? by['zh-CN']
  return local ? onDevice(own) : own
}

// Outside a browser (the fixture server in Node) there is no document or location.
const dom = globalThis as { document?: { documentElement: { lang: string } }; location?: { reload(): void } }

try {
  if (dom.document) dom.document.documentElement.lang = content
} catch {
  // No document (a build step or a server): nothing to mark.
}

// Remembers the default language the server reported, for the next load when the browser has nothing better.
export function rememberDefaultLanguage(tag: string | undefined): void {
  const r = resolveLanguage(tag)
  if (r === '' || readStorage(DEFAULT_LANG_KEY) === r) return
  try {
    // en-US is what a missing one means: nothing to keep.
    if (r === DEFAULT_LANGUAGE) localStorage.removeItem(DEFAULT_LANG_KEY)
    else localStorage.setItem(DEFAULT_LANG_KEY, r)
  } catch {
    // Storage is blocked: the next load decides without it.
  }
}

// Saves the choice and reloads. `remote` tells the server first (the account's language); it is waited for a moment
// at most and its failure changes nothing, since the browser's choice is the one in effect. When storage is blocked
// the choice cannot be kept, and a reload would only bring the same language back (and cost whatever the page held):
// nothing happens, and false says so.
// `who` is the person who chose it (none: nobody is signed in).
export function setLanguage(next: Lang, remote?: () => Promise<unknown>, who = ''): boolean {
  try {
    // (Without a storage this throws, as one that is blocked does.)
    const storage = lastingStorage()!
    storage.setItem(LANG_KEY, next)
    storage.setItem(LANG_OF_KEY, who)
  } catch {
    return false
  }
  const reload = () => dom.location?.reload()
  const noted = whenNoted()
  if (!remote && !noted) {
    reload()
    return true
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const wait = new Promise<void>((done) => {
    timer = setTimeout(done, 2000)
  })
  void Promise.race([Promise.all([remote?.().catch(() => undefined), noted]), wait]).then(() => {
    clearTimeout(timer)
    reload()
  })
  return true
}

// `who` signs in, and gets the language of their account: it is saved and the page reloads once. Not where they chose one
// here, which wins; one that was chosen while nobody was signed in is taken to be theirs. What another person chose, or was
// only taken from an account, is no choice of theirs. False when nothing was done.
export function adoptAccountLanguage(accountLang: string | undefined, who: string): boolean {
  if (hasChoice()) {
    const of = readStorage(LANG_OF_KEY) ?? ''
    if (of === who) return false
    if (of === '') {
      try {
        lastingStorage()?.setItem(LANG_OF_KEY, who)
      } catch {
        // Storage is blocked: it stays nobody's.
      }
      return false
    }
  }
  const tag = resolveLanguage(accountLang)
  if (tag === '' || tag === lang) return false
  return setLanguage(tag, undefined, OF_ACCOUNT)
}

// The tag a dictionary formats dates, numbers and lists with: the person's own when the dictionary is the one their
// language reads (`en-GB` gets British date order from the en-US texts), else the dictionary's own tag.
export const tagFor = (dictionary: Content): Lang => (content === dictionary ? lang : dictionary)
