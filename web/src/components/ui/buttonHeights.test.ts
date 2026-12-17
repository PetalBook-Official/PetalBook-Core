import ts from 'typescript'
import { describe, expect, it } from 'vitest'

// On a desktop every button is its own size (default 32, sm 28, icon 32): a page does not make one taller to match its
// neighbours. A touch screen has its own heights inside the Button itself (36 with a 44 px tap area). So a Button, or a
// link made to look like one with buttonVariants, does not carry h-9 to h-11, size-9 to size-11 or min-h-9 to min-h-11 in its
// className, at any breakpoint (only `pointer-coarse:` heights, the touch screen's). A field's height, or a row's, is not a button's: those stay with the field or the row.

const sources = import.meta.glob<string>('/src/**/*.tsx', { query: '?raw', import: 'default', eager: true })

// A height class of 36, 40 or 44 px (with a variant in front of it too: sm:h-10, lg:min-h-10). `pointer-coarse:h-9` is the
// touch screen's own and is not one.
const TALL = /(?<![\w:@[\]=*-])(?!pointer-coarse:)(?:[\w@[\]=*-]+:)*(?:h|size|min-h)-(?:9|10|11)(?![\w-])/

// The places that keep one, each with the reason: the file ends with `file`, and the class text has `has`.
const ALLOWED: { file: string; has: string; reason: string }[] = [
  {
    file: '/src/components/ui/data-table.tsx',
    has: '-10',
    reason: 'the table is being reworked on its own branch; its buttons follow when that branch merges',
  },
  {
    file: '/src/components/editor/KeyboardBar.tsx',
    has: 'size-11',
    reason: 'the bar above a phone keyboard exists on a touch screen only; its keys are 44 px on purpose',
  },
  {
    file: '/src/components/settings/SettingsRoute.tsx',
    has: 'size-11',
    reason: 'the menu button of the phone layout (md:hidden); the file is being changed on another branch',
  },
  {
    file: '/src/pages/auth/LoginPage.tsx',
    has: '-10',
    reason:
      'the sign-in form: its buttons stand in one column with the 40 px fields and match them, before any account',
  },
  {
    file: '/src/pages/auth/SsoEntryPage.tsx',
    has: '-10',
    reason: 'the sign-in form: its button sits beside a 40 px field and matches it',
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
  {
    file: '/src/components/layout/TenantVerify.tsx',
    has: '-10',
    reason: 'the re-verification of a sign-in (password, passkey, single sign-on): the sign-in form in a dialog',
  },
]

function offenders(file: string, text: string, ignoreAllowed = false): string[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found: string[] = []
  const visit = (n: ts.Node) => {
    let region: ts.Node | undefined
    if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
      if (n.tagName.getText(sf) === 'Button') region = n.attributes
    } else if (ts.isCallExpression(n) && n.expression.getText(sf) === 'buttonVariants') {
      region = n
    }
    if (region) {
      // Only the className of the button itself, not the elements it renders as or contains.
      const own = ts.isJsxAttributes(region)
        ? region.properties.filter((p) => ts.isJsxAttribute(p) && p.name.getText(sf) === 'className')
        : [region]
      for (const p of own) {
        const t = p.getText(sf)
        if (TALL.test(t) && (ignoreAllowed || !ALLOWED.some((a) => file.endsWith(a.file) && t.includes(a.has)))) {
          const { line } = sf.getLineAndCharacterOfPosition(p.getStart(sf))
          found.push(`${file}:${line + 1} ${t.slice(0, 90)}`)
        }
      }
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
      expect(file && offenders(file, sources[file], true).some((o) => o.includes(a.has))).toBeTruthy()
    }
  })

  it('sees a tall button when there is one', () => {
    const bad = offenders(
      '/src/x.tsx',
      `const a = <Button className="h-10 sm:h-8" />; const b = <Button size="sm" className="lg:min-h-10" />;
       const c = buttonVariants({ className: 'size-10' }); const d = <Input className="h-10" />; const e = <Button className="h-8" />`,
    )
    expect(bad).toHaveLength(3)
  })
})
