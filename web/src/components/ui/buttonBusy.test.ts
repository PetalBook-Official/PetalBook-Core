import { describe, expect, it } from 'vitest'

// A button that runs a request shows it in one way everywhere: `busy` (ui/button), a spinner in the place of its words.
// Words that change with the wait, or a spinner made by hand, are a button that does not move, or moves in its own way.

const files = import.meta.glob('/src/**/*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>

// path: how many of its buttons may, and why.
const ALLOWED: Record<string, { max: number; why: string }> = {}

// The opening tag that starts at `from`, to its `>`.
function tagEnd(s: string, from: number): number {
  let depth = 0
  for (let i = from; i < s.length; i++) {
    if (s[i] === '{') depth++
    else if (s[i] === '}') depth--
    else if (s[i] === '>' && depth === 0) return i
  }
  return s.length
}

const WAITS =
  /<(Spinner|Loader2)\b|\b(busy|isPending|pending|saving|running|working|sending)\s*\?\s*[\w.]*[\w]*ing\w*\s*:/

function found(): Map<string, number> {
  const out = new Map<string, number>()
  for (const [path, s] of Object.entries(files)) {
    if (/\.test\.tsx$|\/components\/ui\//.test(path)) continue
    for (const m of s.matchAll(/<(Button|AddButton|AlertDialogAction)\b/g)) {
      const end = tagEnd(s, m.index + m[0].length)
      if (s[end - 1] === '/') continue
      const body = s.slice(end + 1, s.indexOf(`</${m[1]}>`, end))
      if (!/\bbusy=/.test(s.slice(m.index, end)) && WAITS.test(body)) {
        const line = s.slice(0, m.index).split('\n').length
        const key = path.replace('/src/', '')
        out.set(key, (out.get(key) ?? 0) + 1)
        lines.push(`${key}:${line}`)
      }
    }
  }
  return out
}
const lines: string[] = []

describe('a button whose request is running', () => {
  const now = found()
  it('says so with `busy`, not with other words or a spinner of its own', () => {
    const over = [...now].filter(([f, n]) => n > (ALLOWED[f]?.max ?? 0)).map(([f]) => f)
    expect(lines.filter((l) => over.includes(l.split(':')[0]))).toEqual([])
  })
  it('lists no file that has none any more', () => {
    expect(Object.keys(ALLOWED).filter((f) => !now.has(f))).toEqual([])
  })
})
