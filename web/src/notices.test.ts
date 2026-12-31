// A notice across the top of a page is made with the one template (components/layout/Notice), and in no other way.
import { describe, expect, it } from 'vitest'

const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.*', '!/src/testing/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
})
const TEMPLATE = '/src/components/layout/Notice.tsx'

// What the notices at the top of a page are found by. A page hands the name to <Notice slot="…">.
const SLOTS = [
  'view-as-banner',
  'scoped-banner',
  'emergency-banner',
  'announcement-bar',
  'offline-bar',
  'admin-view-banner',
  'open-space-notice',
  'unsure-notice',
  'readonly-bar',
  'storage-notice',
  'device-notice',
  'settings-notice',
  'lost-access-bar',
  'kept-bar',
  'scope-banner',
  'source-problem',
  'stale-source',
  'notice-host',
]

// A strip of its own: what is told to a screen reader, with a line under it from side to side.
function strips(source: string): string[] {
  return [...source.matchAll(/<(?:div|p|section|aside|output)\b(?:=>|[^>])*>/g)]
    .map((m) => m[0])
    .filter((tag) => /role=\{?["'{][^>]*\b(status|alert)\b/.test(tag) && /(?<![\w-])border-b(?![\w-])/.test(tag))
}

const others = Object.entries(sources).filter(([path]) => path !== TEMPLATE)

describe('a notice across the top of a page', () => {
  it('is found by a strip drawn by hand', () => {
    expect(strips('<div role="status" className="border-b bg-muted px-4">')).toHaveLength(1)
    expect(strips('<p role="alert" className="rounded-md border bg-destructive/10">')).toHaveLength(0)
  })
  it('is not drawn by hand anywhere', () => {
    expect(others.flatMap(([path, source]) => strips(source).map((tag) => `${path}: ${tag}`))).toEqual([])
  })
  it('gives its name to the template, and puts it on no element of its own', () => {
    const own = others.flatMap(([path, source]) =>
      SLOTS.filter((s) => s !== 'notice-host' && new RegExp(`(?<!\\[)data-slot="${s}"`).test(source)).map(
        (s) => `${path}: ${s}`,
      ),
    )
    expect(own).toEqual([])
  })
  it('takes its room and its looks in the template alone', () => {
    const uses = (what: RegExp, but: string[]) =>
      others.filter(([path, s]) => !but.includes(path) && what.test(s)).map(([path]) => path)
    expect(uses(/\buseTopRow\b/, ['/src/components/layout/topRowMotion.ts'])).toEqual([])
    expect(uses(/['"]data-notice['"]/, ['/src/components/layout/topRowMotion.ts', '/src/lib/titleBar.ts'])).toEqual([])
    expect(uses(/\bNOTICE_TONES\b/, ['/src/components/announcements/levels.tsx'])).toEqual([])
  })
})
