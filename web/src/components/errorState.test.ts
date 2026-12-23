import { describe, expect, it } from 'vitest'

// An ErrorState says what was thrown: without `error` a fault of the interface passes for the server's answer, and an
// app would keep an interface that cannot show its pages (lib/appReady).

const sources = import.meta.glob(['/src/**/*.tsx', '!/src/**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

// Each `<ErrorState … />` as written, braces and all.
function tags(source: string): string[] {
  return [...source.matchAll(/<ErrorState\b/g)].map((m) => {
    let depth = 0
    let end = m.index
    for (; end < source.length; end++) {
      if (source[end] === '{') depth++
      else if (source[end] === '}') depth--
      else if (depth === 0 && source.startsWith('/>', end)) break
    }
    return source.slice(m.index, end + 2)
  })
}

describe('ErrorState', () => {
  it('is given what was thrown wherever it is shown', () => {
    const all = Object.entries(sources).flatMap(([file, source]) => tags(source).map((tag) => ({ file, tag })))
    expect(all.length).toBeGreaterThan(100)
    expect(all.filter(({ tag }) => !/\serror=\{/.test(tag)).map(({ file, tag }) => `${file}: ${tag}`)).toEqual([])
  })
})
