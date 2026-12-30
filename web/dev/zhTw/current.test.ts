// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'

// The tool is started as a program, and the whole source is read: slow on a busy machine.
vi.setConfig({ testTimeout: 60_000 })

const web = path.resolve(import.meta.dirname, '../..')
const read = (file: string) => readFileSync(path.join(web, file), 'utf8')

// What the tool is run over here (docs/design/traditional-chinese.md).
const SOURCES = ['src', 'src/lib/navEntries.json', '../client/push/texts']

describe('the Traditional Chinese texts of this repository', () => {
  it('are what the Simplified ones give now', () => {
    const run = () => execFileSync('node', ['dev/zhTw/cli.ts', '--check', ...SOURCES], { cwd: web, stdio: 'pipe' })
    // Fails with the files to write again: npm run zh-tw -- src src/lib/navEntries.json ../client/push/texts
    expect(run).not.toThrow()
  }, 60_000)

  it('are all in the file their readers download', () => {
    const twins = globSync('src/i18n/**/zh-TW.ts', { cwd: web }).map((f) => `./${path.relative('src/i18n', f)}`)
    const listed = [...read('src/i18n/zhTWTexts.ts').matchAll(/^export \* from '(.+)'$/gm)].map((m) => m[1])
    expect(listed.sort()).toEqual(twins.sort())
  })

  it('are imported by nothing that others download too', () => {
    const importers = globSync('src/**/*.{ts,tsx}', { cwd: web })
      .filter((f) => !/\.test\.tsx?$/.test(f) && /(zhTWTexts|\/zh-TW)(\.ts)?'/.test(read(f)))
      .sort()
    expect(importers).toEqual([
      // Read while the app is built, one language to a file.
      'src/components/find/texts.source.ts',
      'src/components/find/texts.ts',
      'src/i18n/zhTW.ts',
      'src/i18n/zhTWTexts.ts',
      'src/lib/icons/useIcons.ts',
    ])
    for (const f of ['src/components/find/texts.ts', 'src/i18n/zhTW.ts', 'src/lib/icons/useIcons.ts'])
      expect(read(f)).not.toMatch(/^import .*(zhTWTexts|\/zh-TW)/m)
  })
})

// The places that name two languages on purpose, with the reason.
const TWO: Record<string, string> = {
  'src/components/settings/HomePanel.tsx': 'the tabs a space begins with where no server says others',
  'src/components/admin/links/linkForm.ts': 'the names the server takes; the Traditional one is kept as it came',
  'src/lib/siteLinks.ts': 'the two names every link has; the Traditional one is read beside them',
  'src/lib/features.tsx': 'the names of a built-in link, which are empty',
  'src/lib/officialDefaults.ts': 'the names of the built-in links, which are empty',
}

const nameOf = (n: ts.Node) => (ts.isStringLiteralLike(n) ? n.text : '')
const lacks = (names: string[]) => names.includes('zh-CN') && names.includes('en-US') && !names.includes('zh-TW')

/** The places of a source that choose between two languages: a table or a list without zh-TW, or a comparison. */
function twoOnly(name: string, source: string): string[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true)
  const found: string[] = []
  const visit = (n: ts.Node): void => {
    const compared =
      ts.isBinaryExpression(n) &&
      /^[!=]==?$/.test(n.operatorToken.getText(file)) &&
      [n.left, n.right].some((side) => ['zh-CN', 'en-US'].includes(nameOf(side)))
    if (
      compared ||
      (ts.isObjectLiteralExpression(n) && lacks(n.properties.map((p) => (p.name ? nameOf(p.name) : '')))) ||
      (ts.isArrayLiteralExpression(n) && lacks(n.elements.map(nameOf)))
    )
      found.push(`${name}:${file.getLineAndCharacterOfPosition(n.getStart(file)).line + 1}`)
    ts.forEachChild(n, visit)
  }
  visit(file)
  return found
}

describe('a choice between languages', () => {
  it('is found where it knows two only', () => {
    expect(twoOnly('a.ts', "pick({ 'en-US': a, 'zh-CN': b })\npick({ 'en-US': a, 'zh-CN': b, 'zh-TW': c })")).toEqual([
      'a.ts:1',
    ])
    expect(twoOnly('a.ts', "content === 'zh-CN' ? a : b")).toEqual(['a.ts:1'])
    expect(twoOnly('a.ts', "const all = ['zh-CN', 'en-US']")).toEqual(['a.ts:1'])
    expect(twoOnly('a.ts', "tagFor('zh-CN')")).toEqual([])
  })

  it('knows Traditional Chinese everywhere in the app', () => {
    const found = globSync('src/**/*.{ts,tsx,json}', { cwd: web })
      .filter((f) => !/\.test\.tsx?$|\.cases\.json$|^src\/(api\/fixtures|testing)\//.test(f))
      .flatMap((f) => {
        const source = read(f)
        return source.includes('zh-CN') || source.includes('en-US')
          ? twoOnly(f, f.endsWith('.json') ? `(${source})` : source)
          : []
      })
    expect(found.filter((at) => !TWO[at.split(':')[0]!])).toEqual([])
    // An exception that is no longer one goes from the list.
    expect(Object.keys(TWO).filter((f) => !found.some((at) => at.startsWith(`${f}:`)))).toEqual([])
  })
})
