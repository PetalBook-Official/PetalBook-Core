// HTML blocks that an empty line does not end: a comment, <pre>, <script> and their like. Without its end mark such a
// block goes on to the end of the page, list item, quote or note it stands in.

interface Kind {
  start: RegExp
  // Whether the block has its end.
  ends: (html: string) => boolean
  // What ends it.
  mark: (html: string, tag: string) => string
}

// The reader takes the brackets of "]]>" in pairs, from the first one on: "]]]>" is no end.
function cdataEnds(html: string): boolean {
  for (let i = html.indexOf(']'); i >= 0; i = html.indexOf(']', i)) {
    if (html[i + 1] !== ']') i++
    else if (html[i + 2] === '>') return true
    else i += 2
  }
  return false
}

const spaced = (mark: string) => (html: string) => (/\s$/.test(html) ? mark : ` ${mark}`)

const KINDS: Kind[] = [
  {
    // These tags end each other.
    start: /^ {0,3}<(script|pre|style|textarea)(?=[\s>]|$)/i,
    ends: (html) => /<\/(?:script|pre|style|textarea)>/i.test(html),
    mark: (html, tag) => `${html.includes('>') ? '' : '>'}</${tag}>`,
  },
  { start: /^ {0,3}<!--/, ends: (html) => html.includes('-->'), mark: spaced('-->') },
  { start: /^ {0,3}<\?/, ends: (html) => html.includes('?>'), mark: spaced('?>') },
  { start: /^ {0,3}<![A-Za-z]/, ends: (html) => html.includes('>'), mark: () => '>' },
  { start: /^ {0,3}<!\[CDATA\[/, ends: cdataEnds, mark: (html) => (html.endsWith(']') ? ' ]]>' : ']]>') },
]

// Whether an HTML tag inside a line would, at the start of one, open a block that only its closing tag ends.
export const opensToTheEnd = (tag: string): boolean => KINDS[0].start.test(tag)

// An HTML block with its end mark, so that it does not take in the blocks after it. Nothing but the mark could part
// them; all that the person wrote stays as it is.
export function ended(html: string): string {
  for (const { start, ends, mark } of KINDS) {
    const match = start.exec(html)
    if (match) return ends(html) ? html : html + mark(html, match[1])
  }
  return html
}

// An unfinished HTML block at the end of a list item or note, without the empty lines after it. They part the item
// from what follows, but are read as part of the block, and would become more with each save.
export function withoutLastLines(html: string): string {
  let end = html.length
  while (end > 0 && /[ \t\r\n]/.test(html[end - 1])) end--
  while (end < html.length && !/[\r\n]/.test(html[end])) end++
  return end < html.length && ended(html) !== html ? html.slice(0, end) : html
}
