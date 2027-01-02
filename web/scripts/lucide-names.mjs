// Writes the names of the Lucide icons the web app ships, one per line, as the
// server checks an icon against them (internal/icons/lucide.txt). The names are
// those of src/lib/icons/lucideAll.ts. Run it again after upgrading lucide-react:
// `node scripts/lucide-names.mjs > names.txt`, and move it there. A name that was
// valid stays valid: one that Lucide gave up has to be in formerNames.ts.
import { readFileSync } from 'node:fs'
import { icons } from 'lucide-react'
import { FORMER_NAMES } from '../src/lib/icons/formerNames.ts'

const kebab = (s) =>
  s
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Za-z])(\d)/g, '$1-$2')
    .toLowerCase()

const names = [...new Set([...Object.keys(icons).map(kebab), ...Object.keys(FORMER_NAMES)])].sort()
const before = readFileSync(new URL('../../internal/icons/lucide.txt', import.meta.url), 'utf8').trim().split('\n')
const lost = before.filter((name) => !names.includes(name))
if (lost.length > 0) {
  console.error(`Not in lucide-react any more, add them to src/lib/icons/formerNames.ts: ${lost.join(', ')}`)
  process.exit(1)
}
process.stdout.write(names.join('\n') + '\n')
