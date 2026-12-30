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
//           an image (with or without a description), links by reference with
//           their definitions, a text of nothing but definitions of web
//           addresses, a link without a text to one, a footnote with its note, a
//           closed formula block (`$$` on lines of their own), bold `**x**`,
//           strike `~~x~~`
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
const TABLE_DELIMITER = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/
// What a link leads to (in `<>` it may have spaces), and the title after it, in any of its three quotes.
const ADDRESS = String.raw`(?:<[^<>\n]+>|[^)\s<][^)\s]*)`
const TITLE = String.raw`(?:[ \t]+(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\((?:\\.|[^()\\\n])*\)))?`
const LABEL = String.raw`(?:\\.|[^\]\\\n])`
// A link has to show a text; a picture needs none.
const LINK = new RegExp(String.raw`(?:!\[${LABEL}*\]|\[${LABEL}+\])\(${ADDRESS}${TITLE}\)`)
// `[name]: address`, on a line of its own, and the two forms that can only mean such a name: `[text][name]`, `[name][]`.
const DEFINITION = new RegExp(String.raw`^ {0,3}\[(?!\^)(${LABEL}+)\]:[ \t]+${ADDRESS}${TITLE}[ \t]*$`)
const REFERENCE = new RegExp(String.raw`\[(${LABEL}*)\]\[(${LABEL}*)\]`, 'g')
const WEB_DEFINITION = /\]:[ \t]+<?https?:\/\//
const EMPTY_LINK = /(?<!!)\[\]\(<?https?:\/\/[^)\s]+>?\)/
const NOTE = /^ {0,3}\[\^([^\]\s]+)\]:/
const MATH_FENCE = /^ {0,3}\$\$[ \t]*$/
const BOLD = /(?<![*\\])\*\*(?=[^\s*])[^*\n]*[^\s*\\]\*\*(?!\*)/
// Double underscores are a Python habit as much as bold (`__init__.py`).
const BOLD_UNDERSCORE = /(?<![\p{L}\p{N}_\\])__(?=[^\s_])[^_\n]*[^\s_\\]__(?![\p{L}\p{N}_])/u
const STRIKE = /(?<![~\\])~~(?=[^\s~])[^~\n]*[^\s~\\]~~(?!~)/
const ITALIC =
  /(?<![*\\])\*(?=[^\s*])[^*\n]*[^\s*\\]\*(?![*])|(?<![\p{L}\p{N}_\\])_(?=[^\s_])[^_\n]*[^\s_\\]_(?![\p{L}\p{N}_])/u
const CODE_SPAN = /(?<!`)`[^`\n]*[^`\s\n][^`\n]*`(?!`)/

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
      if (end < lines.length && lines.slice(i + 1, end).some((l) => l.trim() !== '')) {
        strong.add('math')
        inside.fill(true, i, end + 1)
        i = end
      }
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
    if (LINK.test(line) || EMPTY_LINK.test(line)) strong.add('link')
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

  const outside = lines.filter((_, i) => !inside[i])
  if (referencesResolve(outside)) strong.add('reference')
  // Nothing but definitions: only with addresses that cannot be words ("[note]: tomorrow" reads as a definition too).
  const said = outside.filter((line) => line.trim() !== '')
  if (said.length && said.every((line) => DEFINITION.test(line) && WEB_DEFINITION.test(line))) strong.add('definition')
  if (hasFootnote(outside)) strong.add('footnote')

  const signals = [...strong, ...weak]
  // Code first: a script with comments is not a document, however many `#` it has.
  const looksLikeCode = codeLines >= 2 || (nonEmpty > 0 && codeLines * 3 >= nonEmpty && codeLines > 0 && nonEmpty > 2)
  if (looksLikeCode && !closedFence) return { markdown: false, signals }
  return { markdown: strong.size > 0 || weak.size >= 2, signals }
}

// Names are matched as Markdown matches them.
const named = (label: string) => label.trim().replace(/\s+/g, ' ').toLowerCase()

// Whether a definition is there and referred to.
function referencesResolve(lines: string[]): boolean {
  const defined = new Set<string>()
  const used = new Set<string>()
  for (const line of lines) {
    const definition = DEFINITION.exec(line)
    if (definition) defined.add(named(definition[1]))
    else for (const m of line.matchAll(REFERENCE)) used.add(named(m[2] || m[1]))
  }
  return [...defined].some((name) => used.has(name))
}

function hasFootnote(lines: string[]): boolean {
  const notes = lines.map((line) => NOTE.exec(line)?.[1]).filter((name) => name !== undefined)
  return notes.some((name) => lines.some((line) => line.replace(NOTE, '').includes(`[^${name}]`)))
}

export const looksLikeMarkdown = (text: string): boolean => detectMarkdown(text).markdown
