// Language tags of the daily text: BCP 47 tags in canonical form (zh-CN, en-US, pt-BR), as the server writes them
// (docs/api.md, "The administrators' settings of the daily text").

// The most common region of a bare language: `en` is read as `en-US`. Mirrors engine/langtag (a language that is not
// here is taken as written).
const REGION_OF: Record<string, string> = {
  en: 'US',
  zh: 'CN',
  ja: 'JP',
  ko: 'KR',
  fr: 'FR',
  de: 'DE',
  es: 'ES',
  pt: 'BR',
  ru: 'RU',
  it: 'IT',
  nl: 'NL',
  pl: 'PL',
  tr: 'TR',
  uk: 'UA',
  cs: 'CZ',
  sv: 'SE',
  da: 'DK',
  nb: 'NO',
  fi: 'FI',
  el: 'GR',
  he: 'IL',
  ar: 'SA',
  fa: 'IR',
  hi: 'IN',
  bn: 'BD',
  ta: 'IN',
  th: 'TH',
  vi: 'VN',
  id: 'ID',
  ms: 'MY',
  fil: 'PH',
  ro: 'RO',
  hu: 'HU',
  bg: 'BG',
  ca: 'ES',
  yue: 'HK',
}
// The region a language written in one script and no region is read as.
const REGION_OF_SCRIPT: Record<string, string> = { 'zh-Hans': 'CN', 'zh-Hant': 'TW', 'yue-Hant': 'HK' }

// The canonical form of a well-formed tag whose language is a registered one (`ZH-cn` is `zh-CN`). A loose tag is read as
// the full one: `en` is `en-US`, `zh` and `zh-Hans` are `zh-CN`, `zh-Hant` is `zh-TW`, `ja` is `ja-JP`. Any other valid tag
// is kept as written. null for anything else (`cn`, `english`, `zh_CN`, a private-use tag).
export function canonicalTag(input: string): string | null {
  const s = input.trim()
  if (s === '' || s.length > 35 || !/^[A-Za-z0-9-]+$/.test(s) || /^(x|und)(-|$)/i.test(s)) return null
  let tag: string
  try {
    tag = Intl.getCanonicalLocales(s)[0] ?? ''
  } catch {
    return null
  }
  const parts = tag.split('-')
  const base = parts[0]
  if (base === '' || !knownBase(base)) return null
  if (parts.length === 1) return REGION_OF[base] ? `${base}-${REGION_OF[base]}` : tag
  if (parts.length === 2 && parts[1].length === 4) {
    const r = REGION_OF_SCRIPT[tag]
    return r ? `${base}-${r}` : tag
  }
  if (parts.length === 3 && parts[1].length === 4 && parts[2].length !== 4) {
    // lang-Script-REGION: the script goes when the region implies it.
    if (scriptOf(`${base}-${parts[2]}`) === parts[1]) return `${base}-${parts[2]}`
  }
  return tag
}

// Whether the language subtag is one the platform knows (the registry the server checks against).
function knownBase(base: string): boolean {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' }).of(base) !== undefined
  } catch {
    return false
  }
}

// The script a language tag is written in, by the likely subtags (`zh-TW` is Hant, `zh-CN` Hans).
function scriptOf(tag: string): string {
  try {
    return new Intl.Locale(tag).maximize().script ?? ''
  } catch {
    return ''
  }
}

// The account registry's order (engine/locale): the first of a script is the one its loose tags read as.
const REGISTRY_ORDER = ['en-US', 'zh-CN', 'en-GB', 'zh-SG', 'zh-TW', 'zh-HK']

function rank(tags: string[]): string[] {
  const pos = (t: string) => {
    const i = REGISTRY_ORDER.indexOf(t)
    return i < 0 ? Number.MAX_SAFE_INTEGER : i
  }
  return tags
    .map((t, i) => ({ t, i }))
    .sort((a, b) => pos(a.t) - pos(b.t) || a.i - b.i)
    .map((x) => x.t)
}

// The one of `have` a reader's language is matched to, in this order: the same tag; the same language in the same script
// (zh-HK and zh-MO find zh-TW, zh-SG finds zh-CN, en-GB finds en-US); the same language in any region or script. null
// when none is the reader's language (the caller then shows "all languages").
export function matchTag(reader: string, have: readonly string[]): string | null {
  const r = canonicalTag(reader)
  if (r === null) return null
  const base = r.split('-')[0]
  const same: string[] = []
  for (const h of have) {
    const c = canonicalTag(h)
    if (c === null || c.split('-')[0] !== base) continue
    if (c === r) return c
    same.push(c)
  }
  const ordered = rank(same)
  const script = scriptOf(r)
  return ordered.find((h) => scriptOf(h) === script) ?? ordered[0] ?? null
}
