// The excerpt of a page, built the way the server builds it (engine/page/text.go), for the fixture server.
// Both are tested with the same cases (engine/page/testdata/excerpts.json).

// A run of three or more backquotes or tildes: the character and the length.
function fenceRun(t: string): [string, number] {
  if (!t || (t[0] !== '`' && t[0] !== '~')) return ['', 0]
  let n = 0
  while (n < t.length && t[n] === t[0]) n++
  return [t[0], n]
}

// A formula in a line is its TeX: `$$…$$`, or `$…$` that opens before a non-space and closes after one, not before a
// digit (so prices stay text). An escaped dollar sign is text. Code spans are passed over by the caller.
function inlineMath(s: string): string {
  return s.replace(
    /(?<!\\)\$\$([^$]+?)(?<!\\)\$\$|(?<!\\)\$(?=\S)([^$\n]*?[^\s\\])\$(?!\d)/g,
    (_m, a?: string, b?: string) => (a ?? b ?? '').trim(),
  )
}

// The text of a page for a listing: up to 400 characters, one line per non-blank line of the body. A task item keeps
// its state at the start of the line, as "[x] " or "[ ] ". A block formula is left out, one in a line is its TeX.
export function excerptOf(markdown: string): string {
  const lines: string[] = []
  let fence = ''
  let math = 0 // the length of the `$$` fence of a block formula being read (left out), or 0
  for (const raw of markdown.split('\n')) {
    const t = raw.trim()
    if (!fence) {
      const core = t.replace(/^(\s*>)+ ?/, '').trim()
      if (math) {
        const run = /^\$+$/.exec(core)
        if (run && run[0].length >= math) math = 0
        continue
      }
      // A block formula opens with two or more dollar signs and no other on the line.
      const open = /^(\$\${1,})([^$]*)$/.exec(core.replace(/^([-*+]|\d{1,9}[.)])\s+/, ''))
      if (open) {
        math = open[1].length
        continue
      }
    }
    const [c, n] = fenceRun(t)
    if (n >= 3) {
      if (!fence) {
        fence = c
        continue
      }
      if (c === fence && t.replaceAll(c, '') === '') {
        fence = ''
        continue
      }
    }
    // Inside a code fence the text is kept as it is.
    if (fence) {
      lines.push(t.replace(/\s+/g, ' '))
      continue
    }
    const l = t
      .replace(/^(\s*>)+ ?/, '')
      .replace(/^#{1,6}(\s+|$)/, '')
      .replace(/^\s*([-*+]|\d{1,9}[.)])\s+/, '')
    const task = /^\[([ xX])\]\s+/.exec(l)
    const text = (task ? l.slice(task[0].length) : l)
      // A formula in a line is its TeX: `$$…$$`, or `$…$` that opens before a non-space and closes after one, not
      // before a digit (so prices stay text).
      .split(/(`[^`]*`)/)
      .map((part) => (part.startsWith('`') ? part : inlineMath(part)))
      .join('')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[*_`~|]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    lines.push(task && text ? `${task[1] === ' ' ? '[ ]' : '[x]'} ${text}` : text)
  }
  return Array.from(lines.filter(Boolean).join('\n')).slice(0, 400).join('')
}
