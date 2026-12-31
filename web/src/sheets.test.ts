// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync } from 'node:fs'
import { compile } from 'tailwindcss'
import { describe, expect, it } from 'vitest'
import { CARD_EDGE } from '@/lib/density'
import { KEPT_ROOM, SUNK } from '@/lib/rise'

// Everything that comes from the bottom of the window moves in one way, and what can be pressed in it has the same room
// everywhere: sheets.css says both, and nothing else does (docs/design/motion.md, "Sheets").

const css: string = readFileSync('src/sheets.css', 'utf8')
const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.*', '!/src/testing/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
})
for (const name of ['index', 'motion', 'edges', 'bars', 'titlebar'])
  sources[`/src/${name}.css`] = readFileSync(`src/${name}.css`, 'utf8')
const flat = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ')
const utility = (name: string) => flat(new RegExp(`@utility ${name} \\{([\\s\\S]*?)\\n\\}`).exec(css)?.[1] ?? '')
const found = (what: RegExp, but: string[] = []) =>
  Object.entries(sources)
    .filter(([path]) => !but.includes(path.replace('/src/', '')))
    .flatMap(([path, source]) => (source.match(new RegExp(what, 'g')) ?? []).map((m) => `${path}: ${m}`))

describe('the motion of a sheet', () => {
  it('is the whole of it, from under the window and back, and only its ground fades', () => {
    const calm = 'prefers-reduced-motion'
    const [moves, less] = utility('pb-rise').split(calm) as [string, string]
    expect(moves).toContain('transition-property: translate, filter')
    expect(moves).toMatch(/\[data-starting-style\], \[data-ending-style\]\) \{ translate: 0 var\(--sunk\)/)
    expect(moves).toMatch(/@starting-style \{ translate: 0 var\(--sunk\)/)
    expect(moves).not.toMatch(/opacity: 0/)
    expect(css).toContain(`--sunk: calc(100% + ${SUNK / 16}rem)`)
    // With less motion it fades, and stays where it is.
    expect(less).toContain('transition-property: opacity')
    expect(less).toContain('transition-duration: var(--transition-duration-fast) !important')
    expect(less).not.toContain('--sunk')
    const ground = utility('pb-rise-ground')
    expect(ground).toContain('transition-property: opacity')
    expect(ground).toContain('backdrop-filter: none')
    for (const part of [moves, ground]) {
      expect(part).toContain('transition-duration: var(--transition-duration-rise)')
      expect(part).toMatch(/\[data-ending-style\] \{ transition-duration: var\(--transition-duration-sink\)/)
    }
  })

  it('is taken by everything that comes from the bottom', () => {
    const has = (path: string, what: RegExp) => expect(sources[`/src/components/${path}.tsx`], path).toMatch(what)
    has('ui/dialog', /rises && 'max-sm:pb-rise /)
    has('ui/dialog', /sheet && 'max-sm:pb-rise-ground'/)
    has('ui/sheet', /rises && 'pb-rise'/)
    has('ui/sheet', /rises && 'pb-rise-ground'/)
    has('ui/popover', /'in-data-bar-sheet:pb-rise'/)
    has('ui/dropdown-menu', /'in-data-bar-sheet:pb-rise'/)
    has('editor/KeyboardBar', /'pb-rise absolute inset-x-0 bottom-0/)
    for (const path of ['ui/dialog', 'ui/sheet', 'ui/popover', 'ui/dropdown-menu', 'editor/KeyboardBar'])
      has(path, /useSheetHeight\(/)
  })

  it('leaves with the room it had: a copy keeps every value that goes with the keyboard', () => {
    const vars = new Map(
      [...flat(sources['/src/edges.css']!).matchAll(/(--[\w-]+): ([^;{}]+);/g)].map((m) => [m[1]!, m[2]!]),
    )
    const goes = new Set(['--keyboard', '--view-h', '--view-top', '--view-under'])
    for (let size = 0; size !== goes.size;) {
      size = goes.size
      for (const [name, value] of vars) if ([...goes].some((g) => value.includes(`var(${g})`))) goes.add(name)
    }
    // (Of the search beside a sidebar, which says it itself.)
    goes.delete('--search-top')
    expect([...KEPT_ROOM].sort()).toEqual([...goes].sort())
    // What a rule says of a layer over the keyboard, it says of its copy.
    const alone = flat(sources['/src/edges.css']!).match(/(?<!:is\()html\[data-keyboard\] \[data-layer/g)
    expect(alone).toBeNull()
  })

  it('is no sheet’s own', () => {
    // (The bar at the bottom of a phone goes out of sight with the times of a sheet.)
    const BAR = 'components/layout/BottomBar.tsx'
    expect(sources[`/src/${BAR}`]).toMatch(/duration-rise ease-move[^'"]*data-\[state=away\]:duration-sink/)
    // (A popup over its button slides from it by a few pixels: `data-[side=top]:`.)
    expect(found(/(?<!data-\[side=top\]:)slide-(?:in-from|out-to)-bottom[\w-]*/)).toEqual([])
    expect(found(/[\w-]*(?:starting|ending)-style:-?translate-y-(?!\[-)\S*|(?<![\w-])translate-y-full/, [BAR])).toEqual(
      [],
    )
    // Up from under itself, in a stylesheet or a script. (The editing bar has the times of a sheet.)
    expect(found(/translateY\(100%\)|translate: ['"]?0 100%/, ['components/editor/KeyboardBar.tsx'])).toEqual([])
    // Something at the lower edge with round corners at its top looks like a sheet, and is one.
    const looks = Object.entries(sources).flatMap(([path, source]) =>
      [...source.matchAll(/["'`]([^"'`\n]*\bbottom-0\b[^"'`\n]*rounded-t-[^"'`\n]*)["'`]/g)]
        .filter(([, classes]) => !/pb-rise/.test(classes!))
        .map(() => path),
    )
    expect(looks).toEqual([])
    // The times of a sheet are for sheets, for a whole page on a phone, and for a popover there (motion.css; editor/pop.ts
    // draws it by hand).
    const TIMED = ['sheets.css', 'motion.css', 'lib/motion.ts', 'lib/backing.ts', 'components/ui/sheetHeight.ts']
    expect(
      found(/duration-(?:rise|sink)|MS\.(?:rise|sink)/, [
        ...TIMED,
        BAR,
        'components/editor/KeyboardBar.tsx',
        'components/editor/pop.ts',
        'components/ui/floating-bar.tsx',
        'components/ui/slide.ts',
      ]),
    ).toEqual([])
  })
})

describe('the room of what can be pressed', () => {
  it('is 16 px from the sides and below, 12 above what is at the edge, 12 between two, 20 in a round corner', () => {
    const px = (name: string) => Number(new RegExp(`--press-${name}: ([\\d.]+)rem`).exec(css)?.[1]) * 16
    expect(['side', 'under', 'edge', 'safe', 'gap'].map(px)).toEqual([16, 16, 16, 12, 12])
    expect(flat(css)).toMatch(/html\[data-corner\] \{ --press-edge: 1\.25rem/)
    expect(flat(css)).toContain('--foot-under: max(var(--press-safe), calc(var(--press-edge) - var(--window-under)))')
    expect(readFileSync('src/index.css', 'utf8')).toMatch(/@utility dialog-foot \{[^}]*gap: var\(--press-gap\)/)
  })

  it('is what every foot has, and no caller gives one another', () => {
    for (const path of ['dialog', 'sheet'])
      expect(sources[`/src/components/ui/${path}.tsx`], path).toMatch(
        /Footer\([\s\S]{0,400}px-\(--foot-side\) pt-4 pb-\(--foot-under\)/,
      )
    // A question stands in the middle on every window, with larger answers in a lower foot.
    expect(sources['/src/components/ui/alert-dialog.tsx']).toMatch(
      /Footer\([\s\S]{0,600}px-\(--foot-side\) py-2\.5 phone:py-2 /,
    )
    const own = Object.entries(sources).flatMap(([path, source]) =>
      [...source.matchAll(/<(?:Alert)?(?:Dialog|Sheet)Footer\b[^>]*className="([^"]*)"/g)]
        .filter(([, classes]) => /(?:^|\s)(?:[\w-]+:)*(?:p[xybrl]?|gap(?:-x)?)-/.test(classes!))
        .map(([, classes]) => `${path}: ${classes}`),
    )
    expect(own).toEqual([])
  })

  it('in a card gives way to what a row says of itself', async () => {
    const card = /@utility card-edge \{[\s\S]*?\n\}/.exec(css)![0]
    const theme = '@theme { --spacing: 0.25rem; --breakpoint-md: 48rem; }'
    const out = (await compile(`${theme} @tailwind utilities; ${card}`)).build([
      ...CARD_EDGE.split(' '),
      ...['px-3', 'py-2', 'p-4', 'pl-0', 'max-md:pl-0', 'max-md:pr-2'],
    ])
    const at = (name: string) => {
      const i = out.indexOf(name)
      expect(i, name).toBeGreaterThan(-1)
      return i
    }
    const edge = at('card-edge')
    // One class each, and the later wins: over what the row has on a wide window, under what it has on a narrow one.
    for (const wide of ['.p-4', '.px-3', '.py-2', '.pl-0']) expect(at(wide), wide).toBeLessThan(edge)
    for (const own of ['.max-md\\:pl-0', '.max-md\\:pr-2']) expect(at(own), own).toBeGreaterThan(edge)
    expect(card).not.toMatch(/&&/)
    expect(card).toMatch(/:has\(:where\(/)
  })

  it('is what the close button has', () => {
    for (const path of ['dialog', 'sheet'])
      expect(sources[`/src/components/ui/${path}.tsx`], path).toMatch(/absolute top-[\d.]+ right-\(--press-side\)/)
  })
})
