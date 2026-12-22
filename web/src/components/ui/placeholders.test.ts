import { describe, expect, it } from 'vitest'

// Every placeholder hands over to what was waited for (docs/design/motion.md). The shapes of components/skeletons and
// the bars of ui/skeleton do it by themselves; this reads the sources for what stands in for content in another way:
// words, a spinner, nothing at all. Such a place uses `<Arrive>`, or `pb-fade` or `<Reveal>` on what comes, or it
// is named below with the reason why it does not.
// The administration (components/admin) is not looked at here.

const SOURCES = import.meta.glob<string>(['/src/**/*.tsx', '!/src/**/*.test.tsx', '!/src/components/admin/**'], {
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
  'App.tsx': { suspense: 'the sign-in card has its own steps; the settings dialog opens by itself' },
  'components/ErrorBoundary.tsx': { nothing: 'the page is about to be loaded again' },
  'components/files/FileOps.tsx': { suspense: 'dialogs, which open by themselves' },
  'components/files/StyleDialog.tsx': { nothing: 'a dialog, which opens by itself' },
  'components/onboarding/OnboardingHost.tsx': { suspense: 'dialogs, which open by themselves' },
  'components/search/FilterChips.tsx': { words: 'its lists follow what is typed' },
  'components/skeletons.tsx': { words: 'for a screen reader alone' },
  'components/ui/skeleton.tsx': { pulse: 'the bar itself' },
}

// Still to be done. A place that is done has to leave this list: it only gets shorter.
const TO_DO: Record<string, Rule[]> = {
  // The settings, dialogs and pages of the person's own.
  'components/checks/AttachmentCleanup.tsx': ['words'],
  'components/people/AddPeopleDialog.tsx': ['words'],
  'components/settings/GitHubInstallations.tsx': ['nothing', 'words'],
  'components/settings/SettingsRoute.tsx': ['suspense'],
  'components/settings/SyncPanel.tsx': ['nothing'],
  // The page and what is around it.
  'components/editor/BacklinksPanel.tsx': ['words'],
  'components/editor/EditorSession.tsx': ['suspense'],
  'components/history/HistoryMode.tsx': ['nothing'],
  'components/icons/IconPicker.tsx': ['suspense', 'words'],
  'components/layout/NewSpaceDialog.tsx': ['words'],
  'components/peek/PeekPanel.tsx': ['suspense'],
  'components/search/AllSpaces.tsx': ['nothing'],
  'components/search/AllSpacesSearchView.tsx': ['words'],
  'components/search/SearchDialog.tsx': ['words'],
}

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
