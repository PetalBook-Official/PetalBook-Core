// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { allowed, collectLicenses, owner } from './licenses.ts'

let root: string
const put = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  writeFileSync(path.join(root, file), text)
}
const pkg = (dir: string, name: string, license: string | undefined, files: Record<string, string> = {}) => {
  put(`node_modules/${dir}/package.json`, JSON.stringify({ name, version: '1.0.0', license }))
  for (const [f, text] of Object.entries(files)) put(`node_modules/${dir}/${f}`, text)
}
const id = (file: string) => path.join(root, file)
const run = (moduleIds: string[], assets: string[] = [], embedded: Record<string, string> = {}) =>
  collectLicenses({ root, moduleIds, assets, embedded })

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'licenses-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('the list of third-party licenses', () => {
  it('has every package in the bundle, with its license and notice texts', () => {
    pkg('a', 'a', 'MIT', { LICENSE: 'Copyright A', 'license-update.mjs': 'code' })
    pkg('@s/b', '@s/b', 'Apache-2.0', { 'LICENSE.md': 'Copyright B', NOTICE: 'Notice B' })
    pkg('unused', 'unused', 'MIT', { LICENSE: 'no' })
    put('node_modules/a/i.js', '')
    put('node_modules/@s/b/i.js', '')
    const list = run([id('node_modules/a/i.js'), id('node_modules/@s/b/i.js?v=1'), id('src/x.ts')])
    expect(list.map((e) => [e.name, e.version, e.license])).toEqual([
      ['@s/b', '1.0.0', 'Apache-2.0'],
      ['a', '1.0.0', 'MIT'],
    ])
    expect(list[0]!.text).toContain('Copyright B')
    expect(list[0]!.text).toContain('Notice B')
    expect(list[1]!.text).toBe('Copyright A')
  })

  it('takes the packages a stylesheet imports and a font comes from', () => {
    pkg('css', 'css', 'MIT', { LICENSE: 'Copyright CSS' })
    pkg('font', 'font', 'OFL-1.1', { LICENSE: 'Copyright Font' })
    put('src/index.css', '@import "css";\n@import "./own.css";\n')
    put('src/own.css', '')
    const list = run([id('src/index.css')], ['node_modules/font/a.woff2'])
    expect(list.map((e) => e.name)).toEqual(['css', 'font'])
  })

  it('fails for a package without a license text', () => {
    pkg('a', 'a', 'MIT')
    expect(() => run([id('node_modules/a/i.js')])).toThrow(/a@1\.0\.0: no license text/)
  })

  it('fails for a license that is not on the list, or none', () => {
    pkg('a', 'a', 'SSPL-1.0', { LICENSE: 'x' })
    pkg('b', 'b', undefined, { LICENSE: 'x' })
    expect(() => run([id('node_modules/a/i.js')])).toThrow(/a@1\.0\.0: license SSPL-1\.0/)
    expect(() => run([id('node_modules/b/i.js')])).toThrow(/b@1\.0\.0: license unknown/)
  })

  it('takes the text of a package built into another one from licenses/, for that version only', () => {
    pkg('a', 'a', 'MIT', { LICENSE: 'A' })
    put('node_modules/a/i.js', '// ../../node_modules/.pnpm/inner@2.0.0_x@1/node_modules/inner/i.js\n')
    const ids = [id('node_modules/a/i.js')]
    expect(() => run(ids)).toThrow(/inner@2\.0\.0: no license text.*a/s)
    put('licenses/inner@1.0.0.txt', 'Old')
    expect(() => run(ids, [], { 'inner@2.0.0': 'MIT' })).toThrow(/inner@2\.0\.0: no license text/)
    put('licenses/inner@2.0.0.txt', 'Inner\n')
    expect(() => run(ids)).toThrow(/inner@2\.0\.0: license unknown/)
    expect(run(ids, [], { 'inner@2.0.0': 'MIT' }).find((e) => e.name === 'inner')).toEqual({
      name: 'inner',
      version: '2.0.0',
      license: 'MIT',
      text: 'Inner',
    })
  })

  it('puts the GPL text beside a package that is taken under the GPL', () => {
    pkg('e', 'e', 'EPL-2.0 OR GPL-3.0-or-later', { LICENSE: 'EPL text', 'thirdpartynotices.txt': 'Notices' })
    const ids = [id('node_modules/e/i.js')]
    expect(() => run(ids)).toThrow(/e@1\.0\.0: licenses\/GPL-3\.0\.txt/)
    put('licenses/GPL-3.0.txt', 'GNU GPL')
    expect(run(ids)[0]!.text).toBe('EPL text\n\nNotices\n\nGNU GPL')
  })

  it('finds the package of a path with either kind of separator', () => {
    expect(owner('D:\\w\\node_modules\\@s\\b\\i.js')).toEqual({ name: '@s/b', dir: 'D:/w/node_modules/@s/b' })
    expect(owner('/w/node_modules/a/node_modules/b/i.js')).toEqual({
      name: 'b',
      dir: '/w/node_modules/a/node_modules/b',
    })
    expect(owner('D:\\w\\src\\i.js')).toBeNull()
  })

  it('reads a license expression', () => {
    expect(allowed('(MPL-2.0 OR Apache-2.0)')).toBe(true)
    expect(allowed('EPL-2.0 OR GPL-3.0-or-later')).toBe(true)
    expect(allowed('MIT AND CC-BY-NC-4.0')).toBe(false)
    expect(allowed('EPL-2.0')).toBe(false)
  })
})
