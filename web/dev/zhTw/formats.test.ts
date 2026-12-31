// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toTaiwan } from './convert.ts'
import { sourcePath, transform, twinPath } from './formats.ts'

// The tool is started as a program, and the whole source is read: slow on a busy machine.
vi.setConfig({ testTimeout: 60_000 })

const lines = (...l: string[]) => l.join('\n') + '\n'
// What comes after the header.
const twin = (file: string, source: string) =>
  transform(file, source, toTaiwan).replace(/^\/\/ Written from .*\n\n/, '')

describe('where a twin goes', () => {
  it.each([
    ['src/i18n/home/zh-CN.ts', 'src/i18n/home/zh-TW.ts'],
    ['internal/mail/texts_zh_cn.go', 'internal/mail/texts_zh_tw.go'],
    ['src/zh-CN/text.json', 'src/zh-TW/text.json'],
    ['res/values-zh/strings.xml', 'res/values-b+zh+Hant/strings.xml'],
  ])('%s: %s', (from, to) => {
    expect(twinPath(from)).toBe(to)
    expect(sourcePath(to)).toBe(from)
  })
  it('has none for a file of several languages', () => expect(twinPath('Localizable.xcstrings')).toBe(''))
})

describe('a TypeScript module', () => {
  it('changes the texts and the names of the language, and nothing else', () => {
    const source = lines(
      "import { tagFor } from '../languages'",
      "import { zhCN as shared } from '../zh-CN'",
      "import type { Messages } from './en-US'",
      '',
      '// 文件的说明',
      'export const homeZhCN: Messages = {',
      "  title: '打开文件夹',",
      "  '-updated': '最近更新',",
      "  'signin.mode': { all: '默认', link: 'https://example.com/zh' },",
      "  count: (n: number) => `${n.toLocaleString(tagFor('zh-CN'))} 个文件`,",
      "  saved: (n: number, on: boolean) => (on ? `已保存 ${n > 0 ? `${n} 项` : '全部'}。` : '未保存'),",
      "  days: ['周一', '周二'],",
      "  or: (s: string) => s.replace(/([A-Za-z0-9])或/g, '$1 或'),",
      '  shared,',
      '}',
    )
    expect(twin('home/zh-CN.ts', source)).toBe(
      lines(
        "import { tagFor } from '../languages'",
        "import { zhTW as shared } from '../zh-TW'",
        "import type { Messages } from './en-US'",
        '',
        '// 文件的说明',
        'export const homeZhTW: Messages = {',
        "  title: '開啟資料夾',",
        "  '-updated': '最近更新',",
        "  'signin.mode': { all: '預設', link: 'https://example.com/zh' },",
        "  count: (n: number) => `${n.toLocaleString(tagFor('zh-TW'))} 個檔案`,",
        "  saved: (n: number, on: boolean) => (on ? `已儲存 ${n > 0 ? `${n} 項` : '全部'}。` : '未儲存'),",
        "  days: ['週一', '週二'],",
        "  or: (s: string) => s.replace(/([A-Za-z0-9])或/g, '$1 或'),",
        '  shared,',
        '}',
      ),
    )
  })

  it('says where it comes from', () =>
    expect(transform('a/zh-CN.ts', "export const zhCN = '文件'\n", toTaiwan)).toMatch(
      /^\/\/ Written from zh-CN\.ts by /,
    ))

  it('refuses Chinese written as escapes, which would stay Simplified', () =>
    expect(() => twin('zh-CN.ts', "export const zhCN = '\\u6587\\u4ef6'\n")).toThrow('escape'))

  it('refuses a file that does not parse', () => expect(() => twin('zh-CN.ts', "const a = '文件")).toThrow('zh-CN.ts'))
})

describe('JSON', () => {
  it('has a twin when it is of one language', () =>
    expect(twin('zh-CN.json', '{\n  "locale": "zh_CN",\n  "文件": ["{by} 分享了文件", 3]\n}\n')).toBe(
      '{\n  "locale": "zh_TW",\n  "文件": ["{by} 分享了檔案", 3]\n}\n',
    ))

  it('gets an entry beside each zh-CN one, which a second run brings up to date', () => {
    const source = '{\n  "a": {\n    "en-US": "File",\n    "zh-CN": "文件"\n  }\n}\n'
    const once = twin('nav.json', source)
    expect(once).toBe('{\n  "a": {\n    "en-US": "File",\n    "zh-CN": "文件",\n    "zh-TW": "檔案"\n  }\n}\n')
    expect(twin('nav.json', once)).toBe(once)
    expect(twin('nav.json', once.replace('文件', '文档'))).toBe(once.replace('文件', '文档').replace('檔案', '文件'))
  })

  it('knows the string catalogs of Xcode', () => {
    const entry = (v: string) => `{ "stringUnit" : { "state" : "translated", "value" : "${v}" } }`
    const source = `{ "strings" : { "File %@" : { "localizations" : { "zh-Hans" : ${entry('文件 %@')} } } } }`
    expect(twin('Localizable.xcstrings', source)).toBe(
      source
        .replace(' } } } }', ' } } } }')
        .replace(entry('文件 %@'), `${entry('文件 %@')}, "zh-Hant" : ${entry('檔案 %@')}`),
    )
  })
})

it('gives a table in TypeScript its entries', () =>
  expect(twin('table.ts', "const t = {\n  'en-US': 'File',\n  'zh-CN': `文件 ${n}`,\n}\n")).toBe(
    "const t = {\n  'en-US': 'File',\n  'zh-CN': `文件 ${n}`,\n  'zh-TW': `檔案 ${n}`,\n}\n",
  ))

it('changes the strings of a Go file, not its comments, keys and cases', () =>
  expect(
    twin(
      'texts_zh_cn.go',
      lines(
        'package mail',
        '// 文件',
        'var textsZhCN = map[string]string{',
        '\t"文件": "打开 %s 的\\"文件\\"",',
        '\t"raw":  `保存`,',
        '}',
        'func f() rune { s := "设置"; _ = s; return \'后\' }',
      ),
    ),
  ).toBe(
    lines(
      'package mail',
      '// 文件',
      'var textsZhTW = map[string]string{',
      '\t"文件": "開啟 %s 的\\"檔案\\"",',
      '\t"raw":  `儲存`,',
      '}',
      'func f() rune { s := "設定"; _ = s; return \'後\' }',
    ),
  ))

it('changes what stands between the tags of XML', () =>
  expect(twin('values-zh/strings.xml', '<!-- 文件 -->\n<string name="a">打开 %1$s <b>文件</b></string>\n')).toBe(
    '<!-- 文件 -->\n<string name="a">開啟 %1$s <b>檔案</b></string>\n',
  ))

it('refuses a file it cannot tell the languages of', () =>
  expect(() => twin('mail.go', 'package mail\n')).toThrow('mail.go'))

describe('the command', () => {
  let root: string
  const cli = fileURLToPath(new URL('./cli.ts', import.meta.url))
  const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' })
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'zhtw-'))
    mkdirSync(path.join(root, 'i18n'))
    writeFileSync(path.join(root, 'i18n/zh-CN.json'), '{ "a": "文件和激光" }\n')
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('writes the twins of a directory, and --check fails for one that is missing, stale or left over', () => {
    expect(run('--check', 'i18n')).toMatchObject({ status: 1, stderr: expect.stringContaining('missing') as string })
    expect(run('--report', 'i18n')).toMatchObject({ status: 0, stdout: expect.stringContaining('激光') as string })
    expect(readFileSync(path.join(root, 'i18n/zh-TW.json'), 'utf8')).toBe('{ "a": "檔案和激光" }\n')
    expect(run('--check', 'i18n')).toMatchObject({ status: 0, stderr: '' })
    writeFileSync(path.join(root, 'i18n/zh-CN.json'), '{ "a": "文件夹" }\n')
    expect(run('--check', 'i18n')).toMatchObject({ status: 1, stderr: expect.stringContaining('zh-TW.json') as string })
    run('i18n')
    rmSync(path.join(root, 'i18n/zh-CN.json'))
    expect(run('--check', 'i18n')).toMatchObject({ status: 1, stderr: expect.stringContaining('is gone') as string })
  })
}, 30_000)
