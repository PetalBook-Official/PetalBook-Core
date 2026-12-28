import { expect, it } from 'vitest'

// What depends on a switch, a permission or an ability is not shown while the answer is out (lib/known): no answer must
// not count as yes. A default that says so is found here, by the ways it was written. Where an answer that is there and
// leaves a field out means "allowed" (an older server), that is right, and it is named below with the reason.

const sources = import.meta.glob<string>(
  ['../**/*.{ts,tsx}', '!../**/*.test.*', '!../testing/**', '!../api/fixtures/**'],
  { query: '?raw', import: 'default', eager: true },
)

const GATES = String.raw`(?:\.data\b|[aA]llow|[eE]nabled|[fF]eature|effective|[aA]vailable|offered|[pP]ermission|\bcan[A-Z]|[mM]ail\b|registration\b)`
const WAYS: { name: string; at: RegExp }[] = [
  { name: 'no answer is yes', at: new RegExp(`${GATES}[^\\n]*\\?\\? (?:true\\b|\\{[^}\\n]*: true)`) },
  { name: 'only "no" is no', at: new RegExp(`(?=[^\\n]*${GATES})[\\w)\\]]\\?\\.[^\\n=]*!== false`) },
  {
    name: 'nothing, or allowed',
    at: new RegExp(`!([\\w.?]+) \\|\\| \\1\\??\\.\\w*(?:allowed|enabled|features|permissions|available)\\b`),
  },
]
const RIGHT: { file: string; has: string; why: string }[] = [
  { file: '/lib/storagePressure.ts', has: 'd.prefetchEnabled !==', why: 'the same' },
  { file: '/lib/lastAnswers.ts', has: 'said?.data && said', why: 'answered; absent is on' },
  { file: '/components/sharing/People.tsx', has: 'members.data.adding?.mail', why: 'answered; absent is allowed' },
  {
    file: '/api/hooks.ts',
    has: "can(space, 'read') && space?.canExport",
    why: 'the space is there; absent is allowed',
  },
  { file: '/lib/windowHistory.ts', has: 'canGoBack ??', why: 'a button that is there; the shell does not say' },
  { file: '/lib/windowHistory.ts', has: 'canGoForward ??', why: 'a button that is there; the shell does not say' },
  { file: '/lib/storagePressure.ts', has: 'doc.prefetch?.enabled', why: 'the document is there; absent is on' },
  {
    file: '/components/ui/data-table.tsx',
    has: 'card.canOpen?.(row)',
    why: 'a table that does not say opens every row',
  },
  { file: '/components/settings/HomePanel.tsx', has: 'prefs?.allowed?.own', why: 'the panel waits for prefs' },
  {
    file: '/components/settings/MembersPanel.tsx',
    has: 'inviting?.mail',
    why: 'of the list that is shown; absent is allowed',
  },
  { file: '/components/layout/NewSpaceDialog.tsx', has: '= answered && (!modes', why: 'answered; absent is as before' },
  { file: '/components/admin/useConsoleFeature.ts', has: 'scoped.data && scoped', why: 'answered; absent is on' },
  { file: '/components/admin/SecretsSection.tsx', has: 'settings.data && settings', why: 'answered; absent is on' },
]

it('no answer does not count as yes', () => {
  const found: string[] = []
  const used = new Set<string>()
  for (const [path, text] of Object.entries(sources))
    for (const line of text.split('\n')) {
      if (/^\s*(\/\/|\*)/.test(line)) continue
      const way = WAYS.find((w) => w.at.test(line))
      if (!way) continue
      const right = RIGHT.find(
        (r) => `/${path.replace(/^\.\.\//, '').replace(/^\.\//, 'lib/')}` === r.file && line.includes(r.has),
      )
      if (right) used.add(right.file + right.has)
      else found.push(`${path}: ${way.name}: ${line.trim()}`)
    }
  expect(found).toEqual([])
  // Each exception is still there.
  expect(RIGHT.filter((r) => !used.has(r.file + r.has)).map((r) => r.has)).toEqual([])
})

it('finds each way it was written', () => {
  const wrong = [
    'const siteEmail = open.data?.pages[0]?.emailAllowed ?? true',
    "const tokensOn = data?.features['features.tokens'] !== false",
    'const canServer = !modes || modes.allowed.includes(x)',
    'const invite = members.data?.adding ?? { mail: true, registration: true }',
  ]
  expect(wrong.map((line) => WAYS.some((w) => w.at.test(line)))).toEqual(wrong.map(() => true))
})

// The three states are words, so that each has to be named; as a condition `unknown` and `off` would be true.
const ASKS = '(?:useFeature|useToldFeature|usePresence|useConsoleOffered)'
function bare(text: string): string[] {
  const out: string[] = []
  for (const [, name] of text.matchAll(new RegExp(`const (\\w+) = ${ASKS}\\(`, 'g'))) {
    const as = new RegExp(
      `(?:!${name}\\b(?!\\.)|\\b(?:if|while) \\(${name}\\)|(?<![.'"\\w])${name} (?:&&|\\|\\||\\?) )`,
      'g',
    )
    out.push(...[...text.matchAll(as)].map((m) => m[0]))
  }
  out.push(...[...text.matchAll(new RegExp(`(?:!|if \\(|&& |\\|\\| )${ASKS}\\(`, 'g'))].map((m) => m[0]))
  return out
}
it('no state is a condition by itself', () => {
  expect(bare("const on = useFeature('a')\nreturn on && x")).toHaveLength(1)
  expect(bare("const on = useFeature('a')\nif (on) x()")).toHaveLength(1)
  expect(bare("const on = useFeature('a')\nreturn isOn(on) && on === 'on' && x")).toHaveLength(0)
  expect(Object.entries(sources).flatMap(([path, text]) => bare(text).map((x) => `${path}: ${x}`))).toEqual([])
})
