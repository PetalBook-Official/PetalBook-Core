// What a listing calls a page that has no title: the first line of its body that has text, as plain text, cut to
// LABEL_RUNES characters. This is the server's rule (page.Label and page.PlainText in the engine), ported only as far
// as the first line with text, so that the web app can tell when a draft changes the name a listing shows for a page.
// The expressions are the server's; Go's \s is ASCII only, so it is spelled out here.

const LABEL_RUNES = 30

const S = '[\\t\\n\\f\\r ]'
const reHR = new RegExp(`^([-*_]${S}*){3,}$`)
const reSetext = /^=+$/
const reTableSep = new RegExp(`^\\|?${S}*:?-{1,}:?${S}*(\\|${S}*:?-{1,}:?${S}*)*\\|?$`)
const reQuote = new RegExp(`^(${S}*>)+ ?`)
const reHeading = new RegExp(`^#{1,6}(${S}+|$)`)
const reHeadClose = new RegExp(`${S}+#+${S}*$`)
const reList = new RegExp(`^${S}*([-*+]|\\d{1,9}[.)])${S}+`)
const reTask = new RegExp(`^\\[[ xX]\\]${S}+`)
const reFootDef = new RegExp(`^\\[\\^[^\\]]+\\]:${S}*`)
const N = '[^\\t\\n\\f\\r ]'
const reRefDef = new RegExp(`^\\[[^\\]^]+\\]:${S}*${N}+(${S}+("[^"]*"|'[^']*'|\\([^)]*\\)))?${S}*$`)
const reFootRef = /\[\^[^\]]+\]/g
const reImage = /!\[([^\]]*)\]\([^)]*\)/g
const reLink = /\[([^\]]*)\]\([^)]*\)/g
const reRefLink = /\[([^\]]+)\]\[[^\]]*\]/g
const reAutolink = new RegExp(`<((?:https?|mailto):[^>\\s]+)>`, 'g')
const reBR = new RegExp(`<br${S}*/?>`, 'gi')
const reTag = /<\/?[A-Za-z][^>]*>|<!--.*?-->/g
const reCode = /`+([^`]+)`+/g
const reEscape = /\\([!-/:-@[-`{-~])/g
const reSpaces = new RegExp('[ \\t\\u3000]+', 'g')
const markupChars = '*_`[]<>!~\\#|&'
const ESCAPE_BASE = 0xf0000

const collapseSpaces = (s: string) => s.replace(reSpaces, ' ').trim()
const wordRune = (c: string) => c === '_' || /[\p{L}\p{Nd}]/u.test(c)

function stripEmphasis(input: string): string {
  const s = input.replaceAll('*', '').replaceAll('~~', '')
  if (!s.includes('_')) return s
  const r = Array.from(s)
  let out = ''
  r.forEach((c, i) => {
    if (c === '_') {
      // Inside a word it is part of the text; anywhere else it is a marker.
      if (i > 0 && wordRune(r[i - 1]) && i + 1 < r.length && wordRune(r[i + 1])) out += c
      return
    }
    out += c
  })
  return out
}

function unescapeHtml(s: string): string {
  if (typeof document === 'undefined') return s
  const el = document.createElement('textarea')
  el.innerHTML = s
  return el.value
}

// The text of one trimmed line: '' for a line without text, null for one that is skipped altogether.
function plainLine(line: string): string | null {
  let t = line
  if (t === '' || reHR.test(t) || reSetext.test(t)) return ''
  if (t.includes('|') && reTableSep.test(t)) return null
  if (reRefDef.test(t)) return null
  t = t.replace(reQuote, '').replace(reHeading, '').replace(reHeadClose, '').replace(reList, '')
  const task = reTask.exec(t)
  if (task) t = t.slice(task[0].length)
  t = t.replace(reFootDef, '')
  if (t.startsWith('|')) t = t.replace(/^\|+|\|+$/g, '').replaceAll('|', ' ')
  if ([...markupChars].some((c) => t.includes(c))) {
    t = t
      .replace(reBR, '')
      .replace(reAutolink, '$1')
      .replace(reImage, '$1')
      .replace(reLink, '$1')
      .replace(reRefLink, '$1')
      .replace(reFootRef, '')
      .replace(reCode, '$1')
      .replace(reTag, '')
    t = t.replace(reEscape, (m) => String.fromCodePoint(ESCAPE_BASE + m.charCodeAt(1)))
    t = stripEmphasis(t)
    t = Array.from(t)
      .map((c) => {
        const p = c.codePointAt(0)!
        return p > ESCAPE_BASE && p < ESCAPE_BASE + 128 ? String.fromCodePoint(p - ESCAPE_BASE) : c
      })
      .join('')
    if (t.includes('&') && t.includes(';')) t = unescapeHtml(t)
  }
  return collapseSpaces(t)
}

/** Plain text, cut to what a listing shows. */
export const cutLabel = (text: string): string => cutRunes(collapseSpaces(text.replace(/\s+/g, ' ')), LABEL_RUNES)
function cutRunes(s: string, n: number): string {
  const t = s.trim()
  const r = Array.from(t)
  if (r.length <= n) return t
  return r.slice(0, n).join('').trimEnd() + '…'
}

// The label of a page whose title is `title`: the title, else the first line of the body that has text; '' for neither.
export function pageLabel(title: string, body: string): string {
  const t = title.trim()
  if (t) return t
  let fence = ''
  for (const raw of body.split('\n')) {
    const line = raw.trim()
    const run = /^(`{3,}|~{3,})/.exec(line)
    if (run) {
      if (!fence) {
        fence = run[1][0]
        continue
      }
      if (run[1][0] === fence && line.replaceAll(fence, '') === '') {
        fence = ''
        continue
      }
    }
    const text = fence ? collapseSpaces(line) : plainLine(line)
    if (text) return cutRunes(text, LABEL_RUNES)
  }
  return ''
}
