// Writes welcome/zh-TW from welcome/zh-CN with the converter and word list of web/dev/zhTw: change those, never a
// zh-TW page. File names and the links between the pages are converted alike; each page has an id of its own, so that
// the languages can lie in one space. With --check nothing is written, and it fails when a page is not what its source
// gives now. `npm ci` in web/ comes first.

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { toTaiwan } from '../web/dev/zhTw/convert.ts'

const from = path.join(import.meta.dirname, 'zh-CN')
const to = path.join(import.meta.dirname, 'zh-TW')
const check = process.argv.includes('--check')

const names = readdirSync(from)
const read = (name) => readFileSync(path.join(from, name), 'utf8')
const ids = names.map((name) => /^id: (\w{10})$/m.exec(read(name))[1])
const page = (text) => toTaiwan(ids.reduce((out, id) => out.replaceAll(id, `6J${id.slice(2)}`), text))
const pages = new Map(names.map((name) => [toTaiwan(name), page(read(name))]))

mkdirSync(to, { recursive: true })
const problems = readdirSync(to).filter((name) => !pages.has(name))
for (const [name, text] of pages) {
  const file = path.join(to, name)
  if (!check) writeFileSync(file, text)
  else if (!readdirSync(to).includes(name) || readFileSync(file, 'utf8') !== text) problems.push(name)
}
if (!check) for (const name of problems) rmSync(path.join(to, name))
else if (problems.length > 0) {
  console.error(
    `welcome/zh-TW is not what welcome/zh-CN gives now: ${problems.join(', ')}. Run: node welcome/zh-tw.mjs`,
  )
  process.exitCode = 1
}
