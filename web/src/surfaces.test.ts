// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

// The surfaces that are laid over the page move in one way and dim it by one amount (docs/design/motion.md, "What is
// laid over the page"). jsdom lays nothing out: what is looked at is what each surface is told to do.

const sources = import.meta.glob<string>(['/src/**/*.tsx', '!/src/**/*.test.tsx', '!/src/testing/**'], {
  query: '?raw',
  import: 'default',
  eager: true,
})
const of = (path: string): string => sources[`/src/${path}.tsx`]!
const css = (name: string): string => readFileSync(`src/${name}.css`, 'utf8')
const classes = (source: string, from: string) => {
  const at = source.indexOf(from)
  expect(at, from).toBeGreaterThan(-1)
  return source.slice(at, at + 3000)
}

describe('the menu of a folder or a tag, on a phone', () => {
  const rules = css('motion').match(/@media \(width < 48rem\) \{[\s\S]*?\n\}/)![0]

  it('grows out of its button as other menus do', () => {
    for (const state of ['data-open', 'data-closed'])
      expect(rules).toMatch(new RegExp(`\\[data-slot="context-menu-content"\\][^{]*\\[${state}\\]`))
    expect(of('components/ui/context-menu')).toContain('useSheetHeight(')
    expect(readFileSync('src/components/ui/sheetHeight.ts', 'utf8')).toMatch(/GROWS =\s+.*context-menu-content/)
  })
})

// The rules of a menu and a popover (their motion on a phone, their room under the bar) go by the name of the part. The
// menu of the spaces had one of its own, and opened and closed on a phone as if it were small.
describe('a menu or a popover', () => {
  it('keeps the name of its part', () => {
    const own = Object.entries(sources).flatMap(([path, text]) => {
      const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
      const found: string[] = []
      const look = (node: ts.Node) => {
        if (
          (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
          /^(?:DropdownMenu|Popover|ContextMenu)Content$/.test(node.tagName.getText()) &&
          node.attributes.properties.some((p) => ts.isJsxAttribute(p) && p.name.getText() === 'data-slot')
        )
          found.push(path)
        ts.forEachChild(node, look)
      }
      if (/(?:Menu|Popover)Content/.test(text)) look(file)
      return found
    })
    // (A submenu is another part.)
    expect(own).toEqual(['/src/components/ui/dropdown-menu.tsx'])
  })
})

// Every dialog with something to fill in is a sheet on a phone. These are the ones that stand in the middle: a question,
// something to read, a list of things to press, or one that fills the window. Per file, how many it has.
const IN_THE_MIDDLE: Record<string, number> = {
  'components/admin/DomainsSection': 1, // a question: requests to join that would be canceled
  'components/admin/GroupsPanel': 1, // a question: delete the group
  'components/admin/ProvidersSection': 1, // something to read: the result of a test
  'components/admin/TenantsPanel': 1, // a question: delete the organization
  'components/admin/users/EmergencyDialog': 1, // a question
  'components/calendar/CalendarView': 1, // a list of the day's pages
  'components/editor/ExportDialog': 1, // a list of things to press
  'components/files/ExportFolderDialog': 1, // a list of things to press
  'components/layout/TenantVerify': 1, // a check that the service draws
  'components/onboarding/CopyAsk': 1, // a question
  'components/settings/AccountDataSection': 1, // a question
  'components/settings/DeviceConnect': 1, // a code to read
}

// The opening tags of `DialogContent` that are neither a sheet nor the whole window on a phone.
function inTheMiddle(path: string, text: string): number {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  let n = 0
  const look = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const has = node.attributes.properties.some(
        (a) => ts.isJsxAttribute(a) && /^(?:sheet|scroll|full)$/.test(a.name.getText()),
      )
      if (node.tagName.getText() === 'DialogContent' && !has) n++
    }
    ts.forEachChild(node, look)
  }
  look(file)
  return n
}

describe('a dialog with a form', () => {
  it('is a sheet on a phone, and only what is listed stands in the middle', () => {
    const found = Object.fromEntries(
      Object.entries(sources)
        .map(([path, text]) => [path.slice('/src/'.length, -'.tsx'.length), inTheMiddle(path, text)] as const)
        .filter(([, n]) => n > 0),
    )
    expect(found).toEqual(IN_THE_MIDDLE)
  })
})

// The way out, said by the surface itself or for its copy (`data-closed:`).
const GOES = /(data-closed:)?duration-base (data-closed:)?ease-leave (data-closed:)?animate-out/
const PHONE_WAY = /max-md:data-ending-style:opacity-100 max-md:data-starting-style:opacity-100/

describe('a drawer and a panel at a side', () => {
  it('comes in 250 ms ease-move and goes in 200 ms ease-leave', () => {
    const drawer = classes(of('components/ui/sheet'), "'group/depth @container/sheet")
    expect(drawer).toMatch(/duration-slow .*ease-move data-ending-style:duration-base data-ending-style:ease-leave/)
    for (const [path, from] of [
      ['components/editor/BacklinksFrame', '<aside'],
      ['components/peek/PeekPanel', 'data-slot="peek"\n'],
    ] as const) {
      const panel = classes(of(path), from)
      expect(panel, path).toMatch(/duration-slow ease-move animate-in/)
      expect(panel, path).toMatch(GOES)
      expect(panel, path).not.toMatch(/duration-fast/)
    }
  })

  it('goes its whole width on a phone, in one piece, without fading', () => {
    const drawer = classes(of('components/ui/sheet'), "'group/depth @container/sheet")
    expect(drawer).toMatch(PHONE_WAY)
    for (const [side, x] of [
      ['left', '-100%-1rem'],
      ['right', '100%+1rem'],
    ] as const)
      for (const state of ['starting', 'ending'])
        expect(drawer).toContain(`max-md:data-[side=${side}]:data-${state}-style:translate-x-[calc(${x})]`)
    const backlinks = classes(of('components/editor/BacklinksFrame'), '<aside')
    expect(backlinks).toContain('max-md:slide-in-from-right max-md:fade-in-100')
    expect(backlinks).toContain('max-md:slide-out-to-right max-md:fade-out-100')
    const peek = classes(of('components/peek/PeekPanel'), 'data-slot="peek"\n')
    expect(peek).toContain('slide-in-from-right fade-in-100')
    expect(peek).toContain('data-closed:slide-out-to-right data-closed:fade-out-100')
  })

  it('leaves a copy that goes on its way when a peek is closed, and none when the listing goes', () => {
    const peek = of('components/peek/PeekPanel')
    expect(peek).toContain('useExitGhost(undefined, false, true)')
    expect(readFileSync('src/components/ui/exitGhost.ts', 'utf8')).toContain('(beside && !around?.isConnected)')
  })
})

describe('what dims the page', () => {
  it('has one darkness', () => {
    const all = [...Object.entries(sources), ['sheets.css', css('sheets')] as const]
    const darker = all.flatMap(([path, text]) =>
      (
        text.match(
          /(?<![\w:-])bg-black\/(?:30|40)\b|fixed inset-0[^"'`]*bg-black\/(?!10\b)\d+|rgb\(0 0 0 \/ 0\.[3-9]\)/g,
        ) ?? []
      ).map((m) => `${path}: ${m}`),
    )
    expect(darker).toEqual([])
    expect(css('sheets')).toMatch(/@utility pb-rise-ground \{[\s\S]*?background-color: rgb\(0 0 0 \/ 0\.1\)/)
    for (const [path, from] of [
      ['components/editor/BacklinksFrame', 'data-testid="backlinks-backdrop"'],
      ['components/peek/PeekPanel', 'data-slot="peek-backdrop"'],
    ] as const)
      expect(classes(of(path), from), path).toContain('bg-black/10')
  })

  it('takes the time and the curve of its surface', () => {
    for (const path of ['components/ui/dialog', 'components/ui/alert-dialog'])
      expect(of(path), path).toContain(
        'bg-black/10 duration-base ease-enter data-closed:duration-fast data-closed:ease-out',
      )
    expect(of('components/ui/sheet')).toContain(
      'bg-black/10 transition-opacity duration-slow ease-move data-ending-style:duration-base data-ending-style:ease-leave',
    )
    for (const [path, from] of [
      ['components/editor/BacklinksFrame', 'data-testid="backlinks-backdrop"'],
      ['components/peek/PeekPanel', 'data-slot="peek-backdrop"'],
    ] as const) {
      const ground = classes(of(path), from).split('/>')[0]!
      expect(ground, path).toContain('duration-slow ease-move animate-in')
      expect(ground, path).toMatch(GOES)
    }
  })
})

describe('the small motions', () => {
  it.each([
    ['components/ui/switch', 'transition-colors duration-base ease-move'],
    ['components/ui/switch', 'transition-transform duration-base ease-move'],
    ['components/todos/TodosPage', 'transition-transform duration-base ease-move'],
    ['components/licenses/OpenSourceLicenses', 'transition-transform duration-base ease-move'],
    ['components/ui/disclosure', 'transition-transform duration-base ease-move'],
    ['components/admin/StorageBudget', 'transition-transform duration-base ease-move'],
    ['components/admin/home/Attention', 'transition-transform duration-base ease-move'],
    ['components/sharing/GeneralSelect', 'transition-[grid-template-columns] duration-base ease-move'],
    ['components/sharing/PageShareDialog', 'transition-[grid-template-columns] duration-base ease-move'],
    ['components/layout/BarPageTitle', 'transition-[opacity,translate,visibility] duration-base ease-move'],
    ['components/onboarding/Tour', 'transition-[width,background-color] duration-slow ease-move'],
    ['components/auth/AccountCard', 'animate-in fade-in-0 duration-base ease-out'],
    [
      'components/editor/EditorSession',
      'motion-safe:animate-in motion-safe:fade-in motion-safe:duration-fast motion-safe:ease-out',
    ],
    ['components/ui/page-gate', "{ ms: MS.base, ease: 'ease-out' }"],
    ['components/ui/motion', "flow(el, { opacity: 0 }, { ms: MS.fast, ease: 'ease-out' })"],
  ])('%s: %s', (path, what) => expect(of(path)).toContain(what))

  it('fades in what a scope chosen in the search shows', () => {
    expect(of('components/search/SearchDialog')).toContain('<Swap on={scope}>')
  })
})

describe('what is folded away', () => {
  it('opens and closes in its own time: no <details>, which does both in one frame (ui/disclosure)', () => {
    const native = Object.entries(sources).filter(([, text]) => /<details[\s>]/.test(text))
    expect(native.map(([path]) => path)).toEqual([])
  })
})
