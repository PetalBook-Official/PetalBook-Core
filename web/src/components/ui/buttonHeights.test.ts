import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { topBarTextButton } from '@/components/layout/topBarStyles'
import { cn } from 'cn'
import { buttonVariants } from './button'

// On a desktop every button is its own size (default 32, sm 28, icon 32): a page does not make one taller to match its
// neighbors. A touch screen has its own heights inside the Button itself (36 with a 44 px tap area). So a Button, or a
// link made to look like one with buttonVariants, does not carry h-9 to h-11, size-9 to size-11 or min-h-9 to min-h-11 in its
// className, at any breakpoint (only `pointer-coarse:` heights, the touch screen's). A field's height, or a row's, is not a button's: those stay with the field or the row.

const sources = import.meta.glob<string>('/src/**/*.tsx', { query: '?raw', import: 'default', eager: true })

// A height class of 36, 40 or 44 px (with a variant in front of it too: sm:h-10, lg:min-h-10). `pointer-coarse:h-9` is the
// touch screen's own and is not one.
const TALL = /(?<![\w:@[\]=*-])(?!pointer-coarse:)(?:[\w@[\]=*-]+:)*(?:h|size|min-h)-(?:9|10|11)(?![\w-])/

// The places that keep one, each with the reason: the file ends with `file`, and the class text has `has`.
const ALLOWED: { file: string; has: string; reason: string }[] = [
  {
    file: '/src/components/admin/AdminLayout.tsx',
    has: 'size-9',
    reason: 'the phone header’s sidebar button stands where the app’s own is, at its size',
  },
  {
    file: '/src/components/editor/ToolRow.tsx',
    has: 'size-11',
    reason: 'the buttons of the bar above a phone keyboard, 44 px on purpose',
  },
  {
    file: '/src/pages/auth/MailPages.tsx',
    has: 'h-10',
    reason: 'the single sign-in link of the sign-up page: a button in a column with its 40 px fields',
  },
  {
    file: '/src/components/auth/EmailCodeStep.tsx',
    has: 'h-10',
    reason: 'the code step of the sign-in page: its button matches its 40 px field, as on the rest of the page',
  },
  {
    file: '/src/pages/auth/ConsentPage.tsx',
    has: 'min-h-10',
    reason: 'Allow and Deny share the width of the card, at the height of the sign-in card',
  },
  {
    file: '/src/pages/auth/LoginPage.tsx',
    has: '-10',
    reason:
      'the sign-in form: its buttons stand in one column with the 40 px fields and match them, before any account',
  },
  {
    file: '/src/pages/auth/InvitePage.tsx',
    has: '-10',
    reason:
      'the invitation page is a sign-in form: its buttons are at least 40 px on a phone, as the sign-in page asserts',
  },
  {
    file: '/src/components/auth/Captcha.tsx',
    has: '-10',
    reason: 'the check inside the sign-in form: it matches the 40 px fields around it',
  },
  {
    file: '/src/components/auth/PasskeyButton.tsx',
    has: '-10',
    reason: 'the passkey button of the sign-in form: a full-width row under the 40 px fields',
  },
]

// Names of string constants (`const FINGER = 'min-h-11'`), by file, and the exported ones for every file: a class kept in
// a constant and given to a Button is read as if it were written there.
const stringOf = (n: ts.Node | undefined): string | null =>
  n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : null
function constantsOf(file: string, text: string) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const local = new Map<string, string>()
  const exported = new Map<string, string>()
  const visit = (n: ts.Node) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) {
      const v = stringOf(n.initializer)
      if (v !== null) {
        local.set(n.name.text, v)
        const st = n.parent.parent
        if (ts.isVariableStatement(st) && st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword))
          exported.set(n.name.text, v)
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return { local, exported }
}
const GLOBAL = new Map<string, string>()
const LOCAL = new Map<string, Map<string, string>>()
for (const [file, text] of Object.entries(sources)) {
  if (/\.test\./.test(file)) continue
  const { local, exported } = constantsOf(file, text)
  LOCAL.set(file, local)
  for (const [k, v] of exported) GLOBAL.set(k, v)
}

function offenders(file: string, text: string, ignoreAllowed = false): string[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const local = LOCAL.get(file) ?? constantsOf(file, text).local
  const found: string[] = []
  // The text of a class expression, with the constants named in it written out.
  const resolve = (n: ts.Node): string => {
    let out = n.getText(sf)
    const walk = (c: ts.Node) => {
      if (ts.isIdentifier(c) && !(ts.isPropertyAssignment(c.parent) && c.parent.name === c)) {
        const v = local.get(c.text) ?? GLOBAL.get(c.text)
        if (v !== undefined) out += ` ${v}`
      }
      ts.forEachChild(c, walk)
    }
    walk(n)
    return out
  }
  const report = (n: ts.Node) => {
    const t = resolve(n)
    if (TALL.test(t) && (ignoreAllowed || !ALLOWED.some((a) => file.endsWith(a.file) && t.includes(a.has)))) {
      const { line } = sf.getLineAndCharacterOfPosition(n.getStart(sf))
      found.push(`${file}:${line + 1} ${n.getText(sf).slice(0, 90)}`)
    }
  }
  const visit = (n: ts.Node) => {
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      // Only the className of the button itself, not the elements it renders as or contains.
      const isButton = n.tagName.getText(sf) === 'Button'
      for (const p of n.attributes.properties) {
        if (!ts.isJsxAttribute(p) || p.name.getText(sf) !== 'className') continue
        // A link made to look like a button: its className holds a buttonVariants() call, and the rest of it counts.
        if (isButton || p.getText(sf).includes('buttonVariants(')) report(p)
      }
    } else if (ts.isCallExpression(n) && n.expression.getText(sf) === 'buttonVariants') {
      report(n)
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return found
}

describe('the height of a button', () => {
  it('is its size: no Button or button link carries h-9 to h-11, size-9 to size-11 or min-h-9 to min-h-11', () => {
    const bad: string[] = []
    for (const [file, text] of Object.entries(sources)) {
      if (/\.test\./.test(file)) continue
      bad.push(...offenders(file, text))
    }
    expect(bad).toEqual([])
  })

  it('has a reason for every exception, and each exception is still needed', () => {
    for (const a of ALLOWED) {
      expect(a.reason.length).toBeGreaterThan(10)
      const file = Object.keys(sources).find((f) => f.endsWith(a.file))
      // Still needed: the file still has a tall button of the kind the exception names.
      expect(file && offenders(file, sources[file], true).length > 0).toBeTruthy()
    }
  })

  it('sees a tall button when there is one, also through a constant and a link made with buttonVariants', () => {
    const bad = offenders(
      '/src/x.tsx',
      `const a = <Button className="h-10 sm:h-8" />; const b = <Button size="sm" className="lg:min-h-10" />;
       const c = buttonVariants({ className: 'size-10' }); const d = <Input className="h-10" />; const e = <Button className="h-8" />
       const FINGER = 'min-h-11 min-w-11'
       const f = <Button className={FINGER} />; const g = <Button className={\`w-fit \${FINGER}\`} />
       const h = <a className={\`\${buttonVariants({ variant: 'outline' })} h-10\`} />
       const ok = <Button className="pointer-coarse:h-9 h-8" />; const fine = <label className={FINGER} />`,
    )
    expect(bad).toHaveLength(6)
  })
})

// In large text the words of a button can be wider than a phone: they go onto more lines and the button grows. (jsdom has no
// layout, so this holds the classes that do it.)
describe('the words of a button in large text', () => {
  const classes = (size: 'default' | 'xs' | 'sm' | 'lg' | 'icon' | 'icon-xs' | 'icon-sm' | 'icon-lg', className = '') =>
    cn(buttonVariants({ size, className })).split(/\s+/)

  it('wrap inside the place the button stands in, and its height is the least it has', () => {
    for (const size of ['default', 'xs', 'sm', 'lg'] as const) {
      const c = classes(size)
      expect(c, size).toEqual(expect.arrayContaining(['h-fit', 'max-w-full', 'shrink-0']))
      // text-balance would say text-wrap: balance, which wraps in a cell that keeps to one line.
      for (const own of ['whitespace-nowrap', 'whitespace-normal', 'text-balance', 'text-wrap'])
        expect(c, size).not.toContain(own)
      expect(
        c.some((x) => /^min-h-\d+$/.test(x)),
        size,
      ).toBe(true)
      // Firefox does not grow a box that has a height, whatever least height it says.
      expect(
        c.filter((x) => /^(?:[\w-]+:)*h-/.test(x)),
        size,
      ).toEqual(['h-fit'])
    }
  })

  it('leave an icon button as it is', () => {
    for (const size of ['icon', 'icon-xs', 'icon-sm', 'icon-lg'] as const) {
      const c = classes(size)
      expect(c, size).toContain('whitespace-nowrap')
      expect(c, size).not.toContain('h-fit')
      expect(c, size).not.toContain('max-w-full')
    }
  })

  it('are as high to touch as for a mouse in the dialogs that ask for 44 px', () => {
    const bad: string[] = []
    for (const [file, text] of Object.entries(sources))
      for (const [, c] of text.matchAll(/<AlertDialog(?:Action|Cancel)\b(?:[^>]|=>)*?className="([^"]*)"/g))
        if (/(?<![\w:-])min-h-1\d(?!!)/.test(c)) bad.push(`${file}: ${c}`)
    expect(bad).toEqual([])
  })

  it('grow in every page: a button of words is given a least height (min-h-*), not a height', () => {
    // The editor's list of text styles: one line in a box of a set width, cut with an ellipsis.
    const KEEPS = ['/src/components/editor/EditorToolbar.tsx']
    const FIXED = /(?<![\w-])(?:[\w-]+:)*h-(?:\d|\[)[^\s'"`]*/
    const bad: string[] = []
    for (const [file, text] of Object.entries(sources)) {
      if (/\.test\./.test(file) || KEEPS.includes(file)) continue
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
      const visit = (n: ts.Node) => {
        let own = ''
        if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && n.tagName.getText(sf) === 'Button') {
          const of = (name: string) =>
            n.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === name)?.getText(sf) ?? ''
          if (!of('size').includes('icon')) own = of('className')
        } else if (
          ts.isJsxAttribute(n) &&
          /buttonVariants\(/.test(n.getText(sf)) &&
          !/size: '?icon/.test(n.getText(sf))
        )
          own = n.getText(sf)
        const found = own.match(FIXED)
        if (found) bad.push(`${file}: ${found[0]}`)
        ts.forEachChild(n, visit)
      }
      visit(sf)
    }
    expect(bad).toEqual([])
  })

  it('grow in every row: what holds a button of words gives it a least height too, not a height', () => {
    // [&_button[data-variant]]:h-9, *:data-[slot=button]:h-10, with any variant in front.
    const FROM_ABOVE = /(?:\[&[^\s'"`]*button[^\s'"`]*\]|\*:data-\[slot=button\]):h-(?:\d|\[)[^\s'"`]*/g
    const bad: string[] = []
    for (const [file, text] of Object.entries(sources)) {
      if (/\.test\./.test(file)) continue
      for (const [found] of text.matchAll(FROM_ABOVE)) bad.push(`${file}: ${found}`)
    }
    expect(bad).toEqual([])
  })

  it('do not make a button of the top bar taller: its height is the bar’s, and the size gives no least height', () => {
    // On a phone it is a circle of 44 px (bars.css): a least height of 36 px is 72 in text of twice the size.
    const c = classes('default', topBarTextButton)
    expect(c).toContain('h-9')
    expect(c.filter((x) => /(?:^|:)min-h-/.test(x)).sort()).toEqual(['min-h-0', 'pointer-coarse:min-h-0'])
  })

  it('have a place that is no wider than the phone, in the rows of the settings', () => {
    const settings = (name: string) => sources[`/src/components/settings/${name}.tsx`]
    expect(settings('SettingsParts')).toContain('`max-w-full shrink-0 ')
    expect(settings('StorageCard')).toContain('flex max-w-full shrink-0 flex-wrap gap-2')
    expect(settings('StorageCard')).toContain(
      "buttons > 1 ? 'min-w-[min(12rem,100%)] flex-1' : 'min-w-[min(6rem,100%)] flex-1'",
    )
    expect(settings('PublishingPanel')).toContain('grid w-full min-w-0 gap-1')
  })
})

// A row of controls is one height on a desktop: a field is 32 like a Button (the Input and the select are h-8 by
// themselves), so a field beside a button carries no height of its own, and the view bar's icons are the icon size.
describe('the controls of a row', () => {
  const rows: [string, string[]][] = [
    ['/src/components/ui/filter-chip.tsx', ['Input']],
    ['/src/components/admin/roles/SubjectRoles.tsx', ['NativeSelect']],
    ['/src/components/settings/SpaceRolePicker.tsx', ['NativeSelect']],
    ['/src/components/ui/list-toolbar.tsx', ['Input']],
  ]
  it('have no height of their own where a button stands beside them', () => {
    const bad: string[] = []
    for (const [file, tags] of rows) {
      const text = sources[file]
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
      const visit = (n: ts.Node) => {
        if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && tags.includes(n.tagName.getText(sf)))
          for (const p of n.attributes.properties)
            if (ts.isJsxAttribute(p) && p.name.getText(sf) === 'className' && TALL.test(p.getText(sf)))
              bad.push(`${file}: ${p.getText(sf)}`)
        ts.forEachChild(n, visit)
      }
      visit(sf)
    }
    expect(bad).toEqual([])
  })
  it('has one look for the way back in a bar, not that of a button there', () => {
    const own = Object.entries(sources).filter(([, s]) => /className=\{topBar(Text)?Button\}[^<]*<ArrowLeft\b/.test(s))
    expect(own.map(([path]) => path)).toEqual([])
  })
  it('has the view bar and the files filter in icon size, not icon-lg', () => {
    expect(sources['/src/components/views/ViewBar.tsx']).not.toContain('icon-lg')
  })
})
