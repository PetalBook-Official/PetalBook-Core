// Writes the Traditional Chinese (Taiwan) texts from the Simplified ones, which are the source: change those, or
// words.txt, never a zh-TW text. Run it with Node from anywhere, also from another repository:
//
//   node <core>/web/dev/zhTw/cli.ts [--check] [--report] [--out DIR] FILE|DIR...
//
// A zh-CN file (zh-CN.ts, zh-CN.json, texts_zh_cn.go, values-zh/strings.xml) gets a twin beside it, and a file that
// has the languages side by side (Localizable.xcstrings, navEntries.json, a table in TypeScript) its zh-TW entries.
// In a directory only the zh-CN files are taken; a file with several languages is named. The strings of a Go file are
// told apart only by the file: Chinese that shares one with other languages is moved to a file of its own first.
//
//   --check   writes nothing, and fails when a zh-TW text is missing or is not what its source gives now
//   --report  lists the words that words.txt does not decide and that OpenCC holds to be the mainland's
//   --out     writes below DIR instead, for a look at what would come
//
// `npm ci` in Core's web/ comes first. Text from standard input is converted to standard output when no file is named.

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import * as prettier from 'prettier'
import { converter, leftovers, words } from './convert.ts'
import { READABLE, sourcePath, transform, twinPath } from './formats.ts'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { check: { type: 'boolean' }, report: { type: 'boolean' }, out: { type: 'string' } },
})

const left = new Map<string, { taiwan: string; texts: string[] }>()
const convert = converter(words, (piece, text) => {
  for (const { word, taiwan } of leftovers(piece)) {
    const known = left.get(word) ?? { taiwan, texts: [] }
    known.texts.push(text)
    left.set(word, known)
  }
})

const below = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const file = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === 'node_modules' || e.name.startsWith('.') ? [] : below(file)
    return READABLE.includes(path.extname(file)) ? [file] : []
  })

const problems: string[] = []
const shown = (file: string) => path.relative(process.cwd(), file)
// The folder can say the language too (values-zh/strings.xml), also when the command runs inside it.
const files = positionals
  .map((name) => path.resolve(name))
  .flatMap((name) => {
    if (!statSync(name).isDirectory()) return [name]
    const all = below(name)
    for (const f of all) {
      const from = sourcePath(f)
      if (from && !existsSync(from)) problems.push(`${shown(f)}: its source ${path.basename(from)} is gone; delete it`)
    }
    return all.filter((f) => twinPath(f) !== '')
  })

if (positionals.length === 0) process.stdout.write(convert(readFileSync(0, 'utf8')))
for (const file of files) {
  const target = twinPath(file) || file
  let text = transform(file, readFileSync(file, 'utf8'), convert)
  // The words have other widths, so lines break elsewhere.
  if (/\.tsx?$/.test(file)) {
    const config = await prettier.resolveConfig(file)
    if (config) text = await prettier.format(text, { ...config, filepath: target })
  }
  if (values.check) {
    if (!existsSync(target)) problems.push(`${shown(target)}: missing`)
    else if (readFileSync(target, 'utf8') !== text)
      problems.push(`${shown(target)}: not what ${path.basename(file)} gives now`)
    continue
  }
  const to = values.out ? path.join(values.out, shown(target)) : target
  if (values.out && path.relative(values.out, to).startsWith('..'))
    throw new Error(`${target} is outside this directory`)
  mkdirSync(path.dirname(to), { recursive: true })
  writeFileSync(to, text)
}

if (values.report) {
  for (const [word, { taiwan, texts }] of [...left].sort((a, b) => b[1].texts.length - a[1].texts.length)) {
    console.log(`${word} (${taiwan}?) ${texts.length}: ${texts[0]!.trim().slice(0, 60)}`)
  }
}
for (const p of problems) console.error(p)
if (problems.length > 0) {
  if (values.check) console.error('Write them again: node web/dev/zhTw/cli.ts FILE|DIR... (in PetalBook Core)')
  process.exitCode = 1
}
