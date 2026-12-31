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
export const CONTENT_TAGS = ['en-US', 'zh-CN', 'zh-TW'] as const
export type Content = (typeof CONTENT_TAGS)[number]

export interface LanguageInfo {
  tag: Language
  // The language in itself, so it can be found by someone who cannot read the current one.
  name: string
  english: string
  contentOf?: Content
  // What is read where a text is missing in this one.
  next?: Content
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

// What is read next to the content of a language: zh-CN for zh-TW and zh-HK.
export const nextOf = (tag: Language): Content | undefined => byTag.get(contentOf(tag))?.next

// The tags a text is looked for in, first to last: the tag, its content and what is read next to it, the same of the
// default language, and en-US. What is not a registry tag is left out, and no tag is listed twice.
export function fallback(tag: string, def: string): Language[] {
  const out: Language[] = []
  for (const t of [
    tag,
    ...(isLanguage(tag) ? [contentOf(tag), nextOf(tag)] : []),
    def,
    ...(isLanguage(def) ? [contentOf(def), nextOf(def)] : []),
    DEFAULT_LANGUAGE,
  ]) {
    if (isLanguage(t) && !out.includes(t)) out.push(t)
  }
  return out
}

interface Parts {
  lang: string
  script: string
  region: string
}

// The script a language is written in when a tag names none; Chinese is below. Add the language of a new registry
// entry here.
const DEFAULT_SCRIPT: Record<string, string> = { en: 'Latn' }

// The grandfathered tags of RFC 5646, which are not read as any language (the irregular ones are not well formed, the
// regular ones name another language than they spell).
const GRANDFATHERED = new Set([
  'art-lojban', 'cel-gaulish', 'en-gb-oed', 'i-ami', 'i-bnn', 'i-default', 'i-enochian', 'i-hak', 'i-klingon', 'i-lux',
  'i-mingo', 'i-navajo', 'i-pwn', 'i-tao', 'i-tay', 'i-tsu', 'no-bok', 'no-nyn', 'sgn-be-fr', 'sgn-be-nl', 'sgn-ch-de',
  'zh-guoyu', 'zh-hakka', 'zh-min', 'zh-min-nan', 'zh-xiang',
]) // prettier-ignore

// The rules for text here are ASCII only, in the web app and in Go alike (engine/locale): a value with a character
// above 0x7f names no language, only space and tab are trimmed (RFC 9110's optional whitespace), and case is folded for
// ASCII letters alone (so "ſ" and the Kelvin sign are not "s" and "k").
const isASCII = (s: string) => ![...s].some((c) => c.charCodeAt(0) > 0x7f)
const trimOWS = (s: string) => s.replace(/^[ \t]+|[ \t]+$/g, '')
const lowerASCII = (s: string) => s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32))
const upperASCII = (s: string) => s.replace(/[a-z]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 32))

const alpha = (s: string) => /^[A-Za-z]+$/.test(s)
const digits = (s: string) => /^[0-9]+$/.test(s)

// Reads a tag by the grammar of RFC 5646 (language, script, region, variants, extensions such as -u- and -t-, private
// use), without looking any subtag up in a table, so a well-formed tag the tables do not know (en-123) is read like
// any other. Null for what is not well formed, for a grandfathered tag, and for one with an extended language subtag
// (zh-cmn), which names a language of its own. The same function as parseTag in engine/locale.
function parseTag(s: string): Parts | null {
  if (GRANDFATHERED.has(lowerASCII(s))) return null
  const subs = s.split('-')
  if (subs.some((x) => x.length > 8 || !/^[A-Za-z0-9]+$/.test(x))) return null
  let i = 0
  if (subs[0].length < 2 || !alpha(subs[0])) return null
  const p: Parts = { lang: lowerASCII(subs[0]), script: '', region: '' }
  i++
  if (i < subs.length && subs[i].length === 3 && alpha(subs[i])) return null // an extended language subtag
  if (i < subs.length && subs[i].length === 4 && alpha(subs[i])) {
    p.script = upperASCII(subs[i][0]) + lowerASCII(subs[i].slice(1))
    i++
  }
  if (i < subs.length && ((subs[i].length === 2 && alpha(subs[i])) || (subs[i].length === 3 && digits(subs[i])))) {
    p.region = upperASCII(subs[i])
    i++
  }
  // Variants.
  while (i < subs.length && (subs[i].length >= 5 || (subs[i].length === 4 && digits(subs[i][0])))) i++
  // Extensions: a singleton other than x, and at least one subtag of its own.
  while (i < subs.length && subs[i].length === 1 && lowerASCII(subs[i]) !== 'x') {
    i++
    let n = 0
    while (i < subs.length && subs[i].length >= 2) {
      i++
      n++
    }
    if (n === 0) return null
  }
  if (i < subs.length && (lowerASCII(subs[i]) !== 'x' || i + 1 === subs.length)) return null
  if (p.script === '') {
    // Chinese is Traditional in Taiwan, Hong Kong and Macao and Simplified anywhere else, as CLDR has it.
    if (p.lang === 'zh') p.script = ['TW', 'HK', 'MO'].includes(p.region) ? 'Hant' : 'Hans'
    else p.script = DEFAULT_SCRIPT[p.lang] ?? ''
  }
  return p
}

const parts = LANGUAGE_TAGS.map((tag) => ({ tag, ...parseTag(tag)! }))

// The longest tag that is read, and the longest value that is looked at at all: a longer one is no language before it
// is trimmed or cut.
const MAX_TAG_LENGTH = 35
const MAX_INPUT_LENGTH = 256

// Reads what a browser, a header or an old stored value says as a registry tag, or '' when it names no language of
// the registry. It trims the value, reads _ as -, drops a POSIX encoding or modifier (zh_CN.UTF-8) and ignores case.
// A registry tag is itself; otherwise the registry tag of the same language and script is taken, the one of the same
// region first, else the first of that script in the registry (en is en-US, zh-Hant is zh-TW).
export function resolveLanguage(input: unknown): Language | '' {
  if (typeof input !== 'string') return ''
  if (input.length > MAX_INPUT_LENGTH) return ''
  let s = trimOWS(input)
  if (!isASCII(s)) return ''
  const dot = s.search(/[.@]/)
  if (dot >= 0) s = s.slice(0, dot)
  s = s.replaceAll('_', '-')
  if (s === '' || s.length > MAX_TAG_LENGTH) return ''
  const lower = lowerASCII(s)
  const exact = LANGUAGE_TAGS.find((t) => lowerASCII(t) === lower)
  if (exact) return exact
  const p = parseTag(s)
  if (!p) return ''
  let first: Language | '' = ''
  for (const e of parts) {
    if (e.lang !== p.lang || e.script !== p.script) continue
    if (e.region === p.region) return e.tag
    if (first === '') first = e.tag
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
    if (!isASCII(part)) continue // a value with a non-ASCII character is no language, whichever part of the item it is in
    const [head = '', ...params] = part.split(';')
    const tag = trimOWS(head)
    if (tag === '') continue
    let q: number | null = 1
    for (const raw of params) {
      const p = trimOWS(raw)
      const eq = p.indexOf('=')
      if (eq < 0 || lowerASCII(trimOWS(p.slice(0, eq))) !== 'q') continue
      q = qvalue(trimOWS(p.slice(eq + 1)))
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
