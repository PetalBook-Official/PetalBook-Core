// The languages PetalBook knows, and the way a language a browser, a header or an old stored value names is read into
// one of them (docs/api.md, "Languages"). The registry is Core's Go package engine/locale; languages.json is written
// from it, and a test fails when the tags below differ from that file. This file is the web app's side of
// locale.Resolve: languages.cases.json is run against both.

import registry from './languages.json' with { type: 'json' }

// Every registry tag, in the registry's order: the first tag of a script is the one a loose tag of that script
// reads as.
export const LANGUAGE_TAGS = ['en-US', 'zh-CN', 'en-GB', 'zh-SG', 'zh-TW', 'zh-HK'] as const
export type Language = (typeof LANGUAGE_TAGS)[number]

// The tags with content: the ones with dictionaries. Adding one here makes every `pick` and every dictionary table
// that does not have it a type error.
export const CONTENT_TAGS = ['en-US', 'zh-CN'] as const
export type Content = (typeof CONTENT_TAGS)[number]

export interface LanguageInfo {
  tag: Language
  // The language in itself, so it can be found by someone who cannot read the current one.
  name: string
  english: string
  contentOf?: Content
  offered: boolean
}

export const LANGUAGES: readonly LanguageInfo[] = registry as LanguageInfo[]

// The default language until the server says another, and the last of every fallback.
export const DEFAULT_LANGUAGE: Content = 'en-US'

const byTag = new Map<string, LanguageInfo>(LANGUAGES.map((l) => [l.tag, l]))

// A language in itself (`English (UK)`), or the tag when it is none of ours.
export const languageName = (tag: string): string => byTag.get(tag)?.name ?? tag

export const isLanguage = (v: unknown): v is Language => typeof v === 'string' && byTag.has(v)
export const isContent = (v: unknown): v is Content => (CONTENT_TAGS as readonly unknown[]).includes(v)

// The languages a picker lists: the tags with content.
export const offered = (): readonly LanguageInfo[] => LANGUAGES.filter((l) => l.offered)

// The tag with content whose texts a language reads: itself for one with content, its `contentOf` otherwise.
export const contentOf = (tag: Language): Content => byTag.get(tag)?.contentOf ?? (tag as Content)

// The tags a text is looked for in, first to last: the tag, its content, the default language and its content, and
// en-US. What is not a registry tag is left out, and no tag is listed twice.
export function fallback(tag: string, def: string): Language[] {
  const out: Language[] = []
  for (const t of [
    tag,
    isLanguage(tag) ? contentOf(tag) : '',
    def,
    isLanguage(def) ? contentOf(def) : '',
    DEFAULT_LANGUAGE,
  ]) {
    if (isLanguage(t) && !out.includes(t)) out.push(t)
  }
  return out
}

interface Part {
  tag: Language
  lang: string
  script: string
  region: string
}

// Chinese is Traditional in Taiwan, Hong Kong and Macao and Simplified anywhere else (as CLDR has it); another
// language has the script it is written, else its likely one.
function scriptOf(loc: Intl.Locale): string {
  if (loc.script) return loc.script
  if (loc.language === 'zh') return ['TW', 'HK', 'MO'].includes(loc.region ?? '') ? 'Hant' : 'Hans'
  return loc.maximize().script ?? ''
}

const parts: Part[] = LANGUAGE_TAGS.map((tag) => {
  const loc = new Intl.Locale(tag)
  return { tag, lang: loc.language, script: scriptOf(loc), region: loc.maximize().region ?? '' }
})

const MAX_TAG_LENGTH = 35

// Reads what a browser, a header or an old stored value says as a registry tag, or '' when it names no language of
// the registry. It trims the value, reads _ as -, drops a POSIX encoding or modifier (zh_CN.UTF-8) and ignores case.
// A registry tag is itself; otherwise the registry tag of the same language and script is taken, the one of the same
// region first, else the first of that script in the registry (en is en-US, zh-Hant is zh-TW).
export function resolveLanguage(input: unknown): Language | '' {
  if (typeof input !== 'string') return ''
  let s = input.trim()
  const dot = s.search(/[.@]/)
  if (dot >= 0) s = s.slice(0, dot)
  s = s.replaceAll('_', '-')
  if (s === '' || s.length > MAX_TAG_LENGTH) return ''
  const lower = s.toLowerCase()
  const exact = LANGUAGE_TAGS.find((t) => t.toLowerCase() === lower)
  if (exact) return exact
  let loc: Intl.Locale
  try {
    loc = new Intl.Locale(s)
  } catch {
    return ''
  }
  const script = scriptOf(loc)
  const region = loc.maximize().region ?? ''
  let first: Language | '' = ''
  for (const p of parts) {
    if (p.lang !== loc.language || p.script !== script) continue
    if (p.region === region) return p.tag
    if (first === '') first = p.tag
  }
  return first
}

// The cost caps of an Accept-Language header: its first 4 KiB and its first 32 comma-separated items are read.
const MAX_HEADER_BYTES = 4096
const MAX_HEADER_ENTRIES = 32

// A weight as RFC 9110 writes it: 0, 0.xxx (up to three digits), 1 or 1.000. Anything else is not a weight.
function qvalue(s: string): number | null {
  const [whole, frac = ''] = s.split('.', 2)
  if ((whole !== '0' && whole !== '1') || frac.length > 3 || s.split('.').length > 2) return null
  if (!/^\d*$/.test(frac) || (whole === '1' && /[^0]/.test(frac))) return null
  return Number(s)
}

// Reads an Accept-Language header: at most its first 4 KiB (an entry the cap cuts is left out) and its first 32
// items. An entry whose weight is not an RFC qvalue or is 0 is left out; the rest are taken by q, highest first and the
// first listed among equal ones; the first that resolveLanguage reads as a language wins. '' when none does.
export function resolveAcceptLanguage(header: string): Language | '' {
  const bytes = new TextEncoder().encode(header)
  if (bytes.length > MAX_HEADER_BYTES) {
    let h = new TextDecoder().decode(bytes.subarray(0, MAX_HEADER_BYTES))
    if (bytes[MAX_HEADER_BYTES] !== 0x2c) {
      const i = h.lastIndexOf(',')
      if (i < 0) return ''
      h = h.slice(0, i)
    }
    header = h
  }
  const items: { tag: string; q: number }[] = []
  for (const part of header.split(',').slice(0, MAX_HEADER_ENTRIES)) {
    const [head = '', ...params] = part.split(';')
    const tag = head.trim()
    if (tag === '') continue
    let q: number | null = 1
    for (const p of params) {
      const eq = p.trim().indexOf('=')
      if (eq < 0 || p.trim().slice(0, eq).trim().toLowerCase() !== 'q') continue
      q = qvalue(
        p
          .trim()
          .slice(eq + 1)
          .trim(),
      )
      if (q === null) break
    }
    if (q !== null && q > 0) items.push({ tag, q })
  }
  items.sort((a, b) => b.q - a.q) // stable: the first listed among equal weights
  for (const it of items) {
    const r = resolveLanguage(it.tag)
    if (r !== '') return r
  }
  return ''
}
