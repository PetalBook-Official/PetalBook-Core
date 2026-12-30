// Does pasted plain text look like Markdown source?
//
// Wrong in one direction costs little (text pasted as text, which the person can
// still format) and in the other it rewrites what they pasted, so this errs
// toward "no". A text counts as Markdown when it has one strong signal, or two
// different weak ones:
//
//   strong  an ATX heading (`# 标题`), a fenced code block that is closed, a table
//           (a header row over a `| --- |` row), a task item (`- [ ] x`), two
//           or more list items, two or more quote lines, a link `[text](address)`,
//           an image (with or without a description), a link by reference with
//           its definition, a link without a text to a web address, a footnote
//           with its note, a closed formula block (`$$` on lines of their own),
//           bold `**x**`, strike `~~x~~`
//   weak    italic `*x*` / `_x_`, bold `__x__` (Python's `__init__`), inline code `x`, one list item, one quote
//           line, a rule (`---`)
//
// Not counted at all: a lone `- item` or `1. item` (chat text is full of them),
// a bare URL, `#tag` (no space), setext headings, HTML. Text that looks like
// program code (several lines ending in `;` `{` `}` or starting `import`,
// `def`, `const`, `$ `...) is never Markdown, unless it contains a closed fence:
// a `# comment` in a script is not a heading.
//
// Lines inside a fenced block or a formula block are not looked at for anything else.
//
// Code has brackets and dollar signs of its own (`arr[i][j]`, `[^a]`, `echo $$`). So a definition and a note count only
// where a block can start, a definition only with an address that cannot be a word, a reference only where no name
// stands before it, and a formula block only with something of a formula in it.
//
// A pasted text can be long, and one line of it too: nothing here may look at the rest of a line, or of the text,
// from each of its brackets.

export interface Detection {
  markdown: boolean
  // What was found, for tests and for anyone wondering why a paste was converted.
  signals: string[]
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/
const HEADING = /^ {0,3}#{1,6}[ \t]+\S/
const LIST_ITEM = /^ {0,}(?:[-*+]|\d{1,9}[.)])[ \t]+\S/
const TASK = /^ {0,}[-*+][ \t]+\[[ xX]\][ \t]+\S/
const QUOTE = /^ {0,3}>[ \t]?\S/
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
// A block of one line.
const ENDS = new RegExp(`${HEADING.source}|${RULE.source}`)
const TABLE_DELIMITER = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/
// The title of a link, in any of its three quotes.
const TITLE = String.raw`(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^()\\])*\))`
const BARE_ADDRESS = /[^)\s]*/y
const TITLE_END = new RegExp(String.raw`[ \t]+${TITLE}\)`, 'y')
const ANGLE_END = new RegExp(String.raw`<[^<>]+>(?:[ \t]+${TITLE})?\)`, 'y')
// `[name]: address`, on a line of its own.
const DEFINITION = new RegExp(
  String.raw`^ {0,3}\[(?!\^)((?:\\.|[^\]\\])+)\]:[ \t]+(<[^<>]+>|[^\s<]\S*)(?:[ \t]+${TITLE})?[ \t]*$`,
)
// What can only be an address: in angle brackets, with a scheme, a path, an anchor or a file's ending.
const ADDRESS = /^<|^[a-z][a-z\d+.-]*:|[/#]|\.\w/i
const NOTE = /^ {0,3}\[\^([^[\]\s]+)\]:/
// Whether there is a reference at all: `[^1]` that starts no note.
const REFERS_TO_NOTE = /\S[ \t]*\[\^|^[ \t]*\[\^[^[\]\s]+\](?!:)/m
const NOTE_REFERENCE = /\[\^([^[\]\s]+)\](?![+*{])/g
const MATH_FENCE = /^ {0,3}\$\$[ \t]*$/
const FORMULA = /[\\^_=+*/<>{}|-]/
const BOLD = /(?<![*\\])\*\*(?=[^\s*])[^*\n]*[^\s*\\]\*\*(?!\*)/
// Double underscores are a Python habit as much as bold (`__init__.py`).
const BOLD_UNDERSCORE = /(?<![\p{L}\p{N}_\\])__(?=[^\s_])[^_\n]*[^\s_\\]__(?![\p{L}\p{N}_])/u
const STRIKE = /(?<![~\\])~~(?=[^\s~])[^~\n]*[^\s~\\]~~(?!~)/
const ITALIC =
  /(?<![*\\])\*(?=[^\s*])[^*\n]*[^\s*\\]\*(?![*])|(?<![\p{L}\p{N}_\\])_(?=[^\s_])[^_\n]*[^\s_\\]_(?![\p{L}\p{N}_])/u
const CODE_SPAN = /(?<!`)`(?=\s*[^`\s])[^`\n]*`(?!`)/

// Lines that read as program code rather than prose.
const CODE_LINE =
  /[;{}]\s*$|^\s*(?:import\s|from\s+\S+\s+import\s|def\s+\w+\s*\(|function\s+\w+\s*\(|(?:const|let|var)\s+\w+\s*=|#include\b|package\s+\w+|\$\s)/

export function detectMarkdown(text: string): Detection {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const strong = new Set<string>()
  const weak = new Set<string>()
  let listItems = 0
  let quoteLines = 0
  let codeLines = 0
  let nonEmpty = 0
  let closedFence = false

  // First pass: fences and formula blocks, so that what is inside never counts.
  const inside = new Array<boolean>(lines.length).fill(false)
  for (let i = 0; i < lines.length; i++) {
    if (MATH_FENCE.test(lines[i])) {
      let end = i + 1
      while (end < lines.length && !MATH_FENCE.test(lines[end])) end++
      if (end === lines.length) continue
      // (`echo $$` prints a number.)
      if (!lines[i - 1]?.includes('$$') && isFormula(lines.slice(i + 1, end))) {
        strong.add('math')
        inside.fill(true, i, end + 1)
      }
      i = end
      continue
    }
    const open = FENCE.exec(lines[i])
    if (!open) continue
    const marker = open[1]
    // The info string of a backtick fence cannot contain a backtick.
    if (marker[0] === '`' && lines[i].slice(open[0].length).includes('`')) continue
    let end = -1
    for (let j = i + 1; j < lines.length; j++) {
      const m = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(lines[j])
      if (m && m[1][0] === marker[0] && m[1].length >= marker.length) {
        end = j
        break
      }
    }
    if (end < 0) {
      // Never closed: a weak hint only, and the rest is not inspected as Markdown.
      weak.add('fence')
      for (let j = i; j < lines.length; j++) inside[j] = true
      break
    }
    closedFence = true
    strong.add('fence')
    for (let j = i; j <= end; j++) inside[j] = true
    i = end
  }

  const definitions = new Set<string>()
  if (text.includes(']['))
    for (const [, name, address] of defined(DEFINITION, lines, inside))
      if (ADDRESS.test(address)) definitions.add(named(name))

  for (let i = 0; i < lines.length; i++) {
    if (inside[i]) continue
    const line = lines[i]
    if (line.trim() === '') continue
    nonEmpty++
    if (CODE_LINE.test(line)) codeLines++
    // `---` and `- - -` are rules, not list items.
    if (RULE.test(line)) {
      weak.add('rule')
      continue
    }
    if (HEADING.test(line)) strong.add('heading')
    if (TASK.test(line)) strong.add('task')
    if (LIST_ITEM.test(line)) listItems++
    if (QUOTE.test(line)) quoteLines++
    if (definitions.size || (line.includes('](') && line.includes(')'))) {
      const brackets = readBrackets(line, definitions.size > 0)
      if (brackets.link) strong.add('link')
      for (const name of brackets.references) if (definitions.has(name)) strong.add('reference')
    }
    if (BOLD.test(line)) strong.add('bold')
    if (BOLD_UNDERSCORE.test(line)) weak.add('bold underscore')
    if (STRIKE.test(line)) strong.add('strike')
    if (ITALIC.test(line)) weak.add('italic')
    if (CODE_SPAN.test(line)) weak.add('code')
    if (line.includes('|') && i + 1 < lines.length && !inside[i + 1]) {
      const next = lines[i + 1]
      if (next.includes('|') && next.includes('-') && TABLE_DELIMITER.test(next)) strong.add('table')
    }
  }
  if (listItems >= 2) strong.add('list')
  else if (listItems === 1) weak.add('list item')
  if (quoteLines >= 2) strong.add('quote')
  else if (quoteLines === 1) weak.add('quote line')

  if (REFERS_TO_NOTE.test(text) && hasFootnote(lines, inside)) strong.add('footnote')

  const signals = [...strong, ...weak]
  // Code first: a script with comments is not a document, however many `#` it has.
  const looksLikeCode = codeLines >= 2 || (nonEmpty > 0 && codeLines * 3 >= nonEmpty && codeLines > 0 && nonEmpty > 2)
  if (looksLikeCode && !closedFence) return { markdown: false, signals }
  return { markdown: strong.size > 0 || weak.size >= 2, signals }
}

// Names are matched as Markdown matches them.
const named = (label: string) => label.trim().replace(/\s+/g, ' ').toLowerCase()

const isFormula = (lines: string[]) => {
  const text = lines.join('\n').trim()
  return FORMULA.test(text) || /^\S+$/.test(text)
}

// The links and pictures of a line (`[text](address "title")`, a picture also without a text, a link without one only
// to a web address), and the names it refers to (`[text][name]`, `[name][]`). It goes through the line once: from each
// `]` that is not escaped, back to the one before it and on to where an address ends.
function readBrackets(line: string, refers: boolean): { link: boolean; references: string[] } {
  const references: string[] = []
  let link = false
  let from = 0
  // The first `[` from there on.
  let first = line.indexOf('[')
  // Where the address that was looked at last ends, and whether that is the end of a link: for every `](` in it.
  let stop = -1
  let closes = false
  const last = line.lastIndexOf(')')
  const isLink = (at: number): boolean => {
    if (at > last) return false
    if (line[at] === '<') {
      ANGLE_END.lastIndex = at
      return ANGLE_END.test(line)
    }
    if (stop < at) {
      BARE_ADDRESS.lastIndex = at
      stop = at + BARE_ADDRESS.exec(line)![0].length
      TITLE_END.lastIndex = stop
      closes = line[stop] === ')' || TITLE_END.test(line)
    }
    return closes && stop > at
  }
  for (let end = nextClosing(line, 0); end >= 0 && first >= 0;) {
    const next = nextClosing(line, end + 1)
    if (first < from) first = line.indexOf('[', from)
    if (first >= 0 && first < end) {
      const own = line.lastIndexOf('[', end)
      if (!link && line[end + 1] === '(') {
        const picture = line[own - 1] === '!'
        const shown = first < end - 1 || picture
        link = isLink(end + 2) && (shown || /^<?https?:\/\/[^)\s]/.test(line.slice(end + 2, end + 12)))
      } else if (refers && line[end + 1] === '[' && next > 0 && !/[\w)\]]/.test(line[own - 1] ?? ' '))
        references.push(named(line.slice(end + 2, next) || line.slice(own + 1, end)))
    }
    from = end + 1
    end = next
  }
  return { link, references }
}

// The next `]` from `from` on that no backslash escapes, or -1.
function nextClosing(line: string, from: number): number {
  for (let at = line.indexOf(']', from); at >= 0; at = line.indexOf(']', at + 1)) {
    let slashes = 0
    while (line[at - 1 - slashes] === '\\') slashes++
    if (slashes % 2 === 0) return at
  }
  return -1
}

// The definitions or notes of a text (`own`) that stand where a block can start: after an empty line, a heading, a rule
// or a closed block, or right after another of them. (One under a line of text is that text's.)
function defined(own: RegExp, lines: string[], inside: boolean[]): RegExpExecArray[] {
  const found: RegExpExecArray[] = []
  let after = -1
  lines.forEach((line, i) => {
    const match = inside[i] ? null : own.exec(line)
    const before = lines[i - 1]
    if (!match || !(i === 0 || after === i - 1 || inside[i - 1] || !/\S/.test(before) || ENDS.test(before))) return
    found.push(match)
    after = i
  })
  return found
}

function hasFootnote(lines: string[], inside: boolean[]): boolean {
  const notes = new Set(defined(NOTE, lines, inside).map((m) => m[1]))
  if (!notes.size) return false
  return lines.some(
    (line, i) =>
      !inside[i] &&
      line.includes('[^', 1) &&
      [...line.replace(NOTE, '').matchAll(NOTE_REFERENCE)].some((m) => notes.has(m[1])),
  )
}

export const looksLikeMarkdown = (text: string): boolean => detectMarkdown(text).markdown
