import ts from 'typescript'
import { describe, expect, it } from 'vitest'

// Every placeholder hands over to what was waited for (docs/design/motion.md). The shapes of components/skeletons and
// the bars of ui/skeleton do it by themselves; this reads the sources for what stands in for content in another way:
// words, a spinner, nothing at all. Such a place uses `<Arrive>`, or `pb-fade` or `<Reveal>` on what comes, or it
// is named below with the reason why it does not.

const SOURCES = import.meta.glob<string>(['/src/**/*.tsx', '!/src/**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

const WAITS = String.raw`(?:\w+\.)*(?:isPending|isLoading|pending|loading|resolving)`
const RULES = {
  // React holds back what follows a fallback, and keeps an old page while a new one is read: lib/chunk does neither.
  suspense: /<Suspense\b/g,
  // `query.isPending && <p>…`, `if (query.isPending) return <p>…`, `<p>{t.loading}</p>`: words where the content will
  // be. (A box of bars is not: they hand over themselves.)
  words: new RegExp(
    String.raw`(?<!waiting=\{[^}]{0,200})(?:${WAITS}\s*(?:&&|\?|\)\s*return)\s*\(?\s*<(?:p|div|span|li)\b(?![^]{0,240}<Skeleton)|<(?:p|div|span|li)\b[^>]*>\s*\{[\w.]*\.\w*[lL]oading\w*\})`,
    'g',
  ),
  // `if (query.isPending) return null`, `query.isPending ? null : …`: the content comes from nowhere.
  nothing: new RegExp(String.raw`if \([^\n]*${WAITS}\b[^\n]*\) return null|${WAITS}\s*\?\s*null`, 'g'),
  // A bar drawn by hand.
  pulse: /animate-pulse/g,
  // A duration or a curve that is not one of the tokens.
  timing: /(?<![\w-])(?:duration-(?:[1-9]|\[)|ease-(?:linear|in\b|in-out|\[))/g,
} as const
type Rule = keyof typeof RULES

// What stays as it is, and why.
const EXCEPTIONS: Record<string, Partial<Record<Rule, string>>> = {
  'App.tsx': { suspense: 'the sign-in card has its own steps' },
  'components/ErrorBoundary.tsx': { words: 'a mark nobody sees, as the page is about to be loaded again' },
  'components/admin/AuditSection.tsx': { words: 'for a screen reader alone, in the shape of the table' },
  'components/admin/SpacesPanel.tsx': { words: 'follows what is typed in the search' },
  'components/admin/TenantLogo.tsx': { words: 'for a screen reader alone, over a `<Skeleton>`' },
  'components/admin/manage/shared.tsx': { words: 'follows what is typed in the search' },
  'components/admin/reports/CloseDialog.tsx': { words: 'for a screen reader alone, in a shape made of `<Skeleton>`' },
  'components/files/FileOps.tsx': { suspense: 'dialogs, which open by themselves' },
  'components/files/StyleDialog.tsx': { nothing: 'a dialog, which opens by itself' },
  'components/history/HistoryMode.tsx': { nothing: 'a computation, not something drawn' },
  'components/onboarding/OnboardingHost.tsx': { suspense: 'dialogs, which open by themselves' },
  'components/icons/IconPicker.tsx': { words: 'for a screen reader alone, in a shape made of `<Skeleton>`' },
  'components/search/AllSpaces.tsx': { nothing: 'the footer, which fades in with `pb-fade`' },
  'components/search/FilterChips.tsx': { words: 'its lists follow what is typed' },
  'components/skeletons.tsx': { words: 'for a screen reader alone' },
  'components/ui/skeleton-inline.tsx': { pulse: 'the bar itself, in a line' },
  'components/ui/skeleton.tsx': { pulse: 'the bar itself' },
}

// Still to be done. A place that is done has to leave this list: it only gets shorter.
const TO_DO: Record<string, Rule[]> = {}

const found = Object.entries(SOURCES).flatMap(([path, text]) => {
  const file = path.replace('/src/', '')
  const code = text.replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, '')
  return (Object.keys(RULES) as Rule[]).flatMap((rule) => {
    const n = [...code.matchAll(RULES[rule])].length
    return n > 0 ? [{ file, rule, n }] : []
  })
})

describe('placeholders', () => {
  it('reads the sources', () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(300)
  })

  it('hand over to what they stand for', () => {
    const missing = found
      .filter(({ file, rule }) => EXCEPTIONS[file]?.[rule] === undefined && !TO_DO[file]?.includes(rule))
      .map(({ file, rule, n }) => `${file}: ${rule} (${n})`)
    expect(missing).toEqual([])
  })

  it('are not listed once they do', () => {
    const has = (file: string, rule: string) => found.some((f) => f.file === file && f.rule === rule)
    const stale = [
      ...Object.entries(EXCEPTIONS).flatMap(([file, rules]) => Object.keys(rules).map((r) => [file, r])),
      ...Object.entries(TO_DO).flatMap(([file, rules]) => rules.map((r) => [file, r])),
    ].filter(([file, rule]) => !has(file, rule))
    expect(stale).toEqual([])
  })
})

// `Reveal` opens the gap of a flex column or of a grid of one column with it. `space-y-*` is a margin of the children, which
// it does not know: what is below would jump by it, at the start and again at the end.
describe('what opens', () => {
  const spaced = (path: string, text: string) => {
    const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const out: string[] = []
    const look = (node: ts.Node, stack: boolean) => {
      if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = ts.isJsxElement(node) ? node.openingElement : node
        if (stack && /^(?:Reveal|FormNotice)$/.test(tag.tagName.getText()))
          out.push(`${path}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`)
        const name = tag.attributes.properties.find((a) => ts.isJsxAttribute(a) && a.name.getText() === 'className')
        stack = /\bspace-y-/.test(name?.getText() ?? '')
      }
      ts.forEachChild(node, (c) => look(c, stack))
    }
    look(file, false)
    return out
  }

  it('is found in a stack, also behind a condition', () => {
    expect(spaced('a.tsx', `<div className="space-y-2">{on && <Reveal open />}<p><Reveal open /></p></div>`)).toEqual([
      'a.tsx:1',
    ])
  })

  it('is never directly in a stack of margins', () => {
    const files = Object.entries(SOURCES).filter(
      ([, x]) => x.includes('space-y-') && /<(?:Reveal|FormNotice)\b/.test(x),
    )
    expect(files.flatMap(([path, text]) => spaced(path, text))).toEqual([])
  })
})
