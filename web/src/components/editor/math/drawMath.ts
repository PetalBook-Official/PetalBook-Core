// Draws math notation with KaTeX. The library and its stylesheet (with the
// fonts it names) are bundled and load the first time a page shows a formula,
// never before; nothing is fetched from outside.
//
// Safety: a page is untrusted text. KaTeX runs with `trust` off (no links, no
// images, no HTML from a formula), a cap on macro expansion and on sizes, and
// the result is its own markup, which only it writes.

type Katex = typeof import('katex').default

// A formula longer than this is not drawn: the source is shown with a note.
export const MAX_FORMULA_CHARS = 10_000

export type Drawn = { html: string; error?: undefined } | { html?: undefined; error: string }

let loaded: Katex | null = null
let loading: Promise<Katex> | null = null

export const katexNow = (): Katex | null => loaded

// Resolves when KaTeX can draw; rejects when its chunk cannot be loaded (offline with a cold cache).
export function loadKatex(): Promise<Katex> {
  return (loading ??= Promise.all([import('katex'), import('./katexFonts')]).then(
    ([m]) => (loaded = m.default),
    (e: unknown) => {
      loading = null
      throw e
    },
  ))
}

const cache = new Map<string, Drawn>()
const CACHE_ENTRIES = 400

// The drawing of `value`, or why it cannot be drawn. KaTeX has to be loaded (`loadKatex`).
export function drawMath(katex: Katex, value: string, display: boolean): Drawn {
  const key = (display ? 'D' : 'I') + value
  const hit = cache.get(key)
  if (hit) return hit
  let out: Drawn
  if (value.length > MAX_FORMULA_CHARS) out = { error: 'too long' }
  else {
    try {
      out = {
        html: katex.renderToString(value, {
          displayMode: display,
          throwOnError: true,
          strict: 'ignore',
          trust: false,
          maxExpand: 1000,
          maxSize: 100,
          output: 'htmlAndMathml',
        }),
      }
    } catch (e) {
      out = { error: e instanceof Error ? e.message.replace(/^KaTeX parse error: /, '') : String(e) }
    }
  }
  if (cache.size >= CACHE_ENTRIES) cache.delete(cache.keys().next().value as string)
  cache.set(key, out)
  return out
}
