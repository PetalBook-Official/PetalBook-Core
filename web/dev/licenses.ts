import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'

// The copyright lines and license texts of everything of others that the build ships, written as one static file
// (third-party-licenses.json) from the installed packages. The build fails for a package without a text or with a
// license that is not on the list.

export const OUTPUT = 'third-party-licenses.json'

export interface LicenseEntry {
  name: string
  version: string
  license: string
  text: string
}

// Each may be combined with AGPL-3.0. GPL-3.0-or-later is here for elkjs, which offers it beside EPL-2.0 (that one alone
// may not be combined).
const ALLOWED = new Set([
  'MIT',
  'ISC',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'Apache-2.0',
  '0BSD',
  'CC0-1.0',
  'OFL-1.1',
  'MPL-2.0',
  'GPL-3.0-or-later',
])

// A package.json that names no license, read from its license file.
const UNNAMED: Record<string, string> = { 'khroma@2.1.0': 'MIT' }

// Packages that others have built into their published files and that are not installed (mermaid's): their texts are in
// licenses/<name>@<version>.txt, copied from the published package of that version (with LF at the ends of lines), and
// their licenses are those its package.json names. Any other one, or another version, fails the build until its text is added.
const EMBEDDED: Record<string, string> = {
  'chevrotain-allstar@0.5.0': 'MIT',
  'fastdom@1.0.12': 'MIT',
  'js-yaml@4.3.2': 'MIT',
  'langium@4.4.0': 'MIT',
  'vscode-jsonrpc@9.0.3': 'MIT',
  'vscode-languageserver-protocol@3.18.4': 'MIT',
  'vscode-languageserver-textdocument@1.0.15': 'MIT',
  'vscode-languageserver-types@3.18.4': 'MIT',
  'vscode-uri@3.1.0': 'MIT',
}

export function allowed(expression: string): boolean {
  const bare = expression.replace(/^\((.*)\)$/, '$1')
  return bare.split(/\s+OR\s+/).some((choice) => choice.split(/\s+AND\s+/).every((id) => ALLOWED.has(id)))
}

// The files of a package that hold its texts, by name; code of a similar name is not one.
const TEXT_FILE = /^(licen[cs]e|copying|notice|third[-_]?party)/i
const CODE_FILE = /\.([cm]?[jt]sx?|json)$/i

// The package a path inside node_modules belongs to: its name, and its folder. On Windows a joined path has
// backslashes, a module's id has not.
export function owner(given: string): { name: string; dir: string } | null {
  const file = given.replaceAll('\\', '/')
  const at = file.lastIndexOf('node_modules/')
  if (at < 0) return null
  const parts = file.slice(at + 'node_modules/'.length).split('/')
  const name = parts[0]!.startsWith('@') ? `${parts[0]}/${parts[1]}` : parts[0]!
  return { name, dir: file.slice(0, at) + 'node_modules/' + name }
}

const readJSON = (file: string) => JSON.parse(readFileSync(file, 'utf8'))

// The packages a stylesheet imports by name; its own files are followed.
function styleImports(file: string, root: string, seen = new Set<string>()): string[] {
  if (seen.has(file)) return []
  seen.add(file)
  const out: string[] = []
  for (const [, spec] of readFileSync(file, 'utf8').matchAll(/^@(?:import|plugin)\s+["']([^"']+)["']/gm)) {
    if (spec!.startsWith('.')) out.push(...styleImports(path.resolve(path.dirname(file), spec!), root, seen))
    else out.push(owner(path.join(root, 'node_modules', spec!))!.dir)
  }
  return out
}

// What a published file says it was built from, besides its own package: "name@version", or the name alone.
function builtIn(file: string, self: string): string[] {
  const found: string[] = []
  const paths: string[] = [...(readFileSync(file, 'utf8').match(/^\s*\/\/.*node_modules\/.*$/gm) ?? [])]
  if (existsSync(`${file}.map`)) paths.push(...(readJSON(`${file}.map`).sources as string[]))
  for (const p of paths) {
    const inner = owner(p.trim().split(/\s/).pop()!)
    if (!inner || inner.name === self || inner.name === '.pnpm') continue
    // pnpm's folder names the version: ".pnpm/@scope+name@1.0.0_peer@2/node_modules/@scope/name".
    const flat = inner.name.replace('/', '+')
    const version = p.split(`.pnpm/${flat}@`)[1]?.match(/^[^_(/]+/)?.[0]
    found.push(version ? `${inner.name}@${version}` : inner.name)
  }
  return found
}

// The KaTeX fonts have their own license (SIL Open Font License), which the package's file does not give: the copyright
// lines are read from the fonts, and the license's text from a font package that ships it.
function katexFonts(root: string, version: string): LicenseEntry {
  const dir = path.join(root, 'node_modules/katex/dist/fonts')
  const lines = new Set<string>()
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.ttf'))) {
    const notice = fontName(readFileSync(path.join(dir, file)), 0)
    for (const line of notice.split(/\r?\n/)) if (line.trim()) lines.add(line.trim())
  }
  const ofl = readFileSync(path.join(root, 'node_modules/@fontsource-variable/geist/LICENSE'), 'utf8')
  const from = ofl.indexOf('This Font Software is licensed')
  if (lines.size === 0 || from < 0) throw new Error('third-party licenses: the KaTeX fonts’ notice cannot be made')
  return {
    name: 'KaTeX fonts',
    version,
    license: 'OFL-1.1',
    text: `${[...lines].sort().join('\n')}\n\n${ofl.slice(from).trim()}`,
  }
}

// One string of a TrueType font's "name" table (Windows, UTF-16).
function fontName(font: Buffer, id: number): string {
  for (let i = 0; i < font.readUInt16BE(4); i++) {
    const at = 12 + 16 * i
    if (font.toString('latin1', at, at + 4) !== 'name') continue
    const table = font.readUInt32BE(at + 8)
    const strings = table + font.readUInt16BE(table + 4)
    for (let j = 0; j < font.readUInt16BE(table + 2); j++) {
      const r = table + 6 + 12 * j
      if (font.readUInt16BE(r) !== 3 || font.readUInt16BE(r + 6) !== id) continue
      const from = strings + font.readUInt16BE(r + 10)
      return Buffer.from(font.subarray(from, from + font.readUInt16BE(r + 8)))
        .swap16()
        .toString('utf16le')
    }
  }
  return ''
}

export function collectLicenses({
  root,
  moduleIds,
  assets,
  embedded = EMBEDDED,
}: {
  root: string
  // The ids of the modules in the bundle, and the sources of the files it copies.
  moduleIds: string[]
  assets: string[]
  embedded?: Record<string, string>
}): LicenseEntry[] {
  const dirs = new Set<string>()
  const inside = new Map<string, string>()
  for (const id of moduleIds) {
    // The bundler's own helpers are in the bundle too.
    const helper = /^\0(vite|rolldown)\//.exec(id)?.[1]
    if (helper) dirs.add(path.join(root, 'node_modules', helper))
    const file = id.replace(/^\0/, '').split('?')[0]!
    if (file.endsWith('.css') && !owner(file) && existsSync(file)) {
      for (const dir of styleImports(file, root)) dirs.add(dir)
    }
    const own = owner(file)
    if (!own || !path.isAbsolute(file)) continue
    dirs.add(own.dir)
    if (/\.[cm]?js$/.test(file) && existsSync(file))
      for (const inner of builtIn(file, own.name)) inside.set(inner, own.name)
  }
  for (const source of assets) {
    const own = owner(path.resolve(root, source))
    if (own) dirs.add(own.dir)
  }

  const entries = new Map<string, LicenseEntry>()
  const problems: string[] = []
  // A text of the repository's own folder, or '' where it has none.
  const kept = (name: string) => {
    const file = path.join(root, 'licenses', name)
    return existsSync(file) ? readFileSync(file, 'utf8').trim() : ''
  }
  const add = (dir: string) => {
    const pkg = readJSON(path.join(dir, 'package.json'))
    const key = `${pkg.name}@${pkg.version}`
    if (entries.has(key)) return
    const license: string | undefined = typeof pkg.license === 'string' ? pkg.license : UNNAMED[key]
    const text = readdirSync(dir)
      .filter((f) => TEXT_FILE.test(f) && !CODE_FILE.test(f))
      .sort()
      .map((f) => readFileSync(path.join(dir, f), 'utf8').trim())
      .join('\n\n')
      // Vite's file also lists what its own tool is built from; only its helpers are shipped.
      .split(/^# Licenses of bundled dependencies/m)[0]!
      .trim()
    if (!text) problems.push(`${key}: no license text in its package`)
    if (!license || !allowed(license)) problems.push(`${key}: license ${license ?? 'unknown'} is not on the list`)
    // elkjs ships the text of the other license it offers, not of the one it is taken under.
    let gpl = ''
    if (license?.includes('GPL-3.0-or-later')) {
      gpl = kept('GPL-3.0.txt')
      if (!gpl) problems.push(`${key}: licenses/GPL-3.0.txt is missing`)
    }
    const full = [text, gpl].filter(Boolean).join('\n\n')
    entries.set(key, { name: pkg.name, version: pkg.version, license: license ?? '', text: full })
  }
  for (const dir of dirs) add(dir)

  for (const [spec, within] of inside) {
    const at = spec.lastIndexOf('@')
    const name = at > 0 ? spec.slice(0, at) : spec
    const version = at > 0 ? spec.slice(at + 1) : null
    const dir = path.join(root, 'node_modules', name)
    const installed = existsSync(path.join(dir, 'package.json'))
      ? readJSON(path.join(dir, 'package.json')).version
      : null
    if (installed && (!version || installed === version)) {
      add(dir)
      continue
    }
    const text = version ? kept(`${name.replace('/', '+')}@${version}.txt`) : ''
    const license = embedded[spec]
    if (!text) problems.push(`${spec}: no license text, it is built into ${within} and not installed`)
    else if (!license || !allowed(license)) problems.push(`${spec}: license ${license ?? 'unknown'} is not on the list`)
    else entries.set(spec, { name, version: version!, license, text })
  }

  // (The fonts are those of the app's own KaTeX; another package may carry a second one.)
  if (assets.some((a) => a.startsWith('node_modules/katex/dist/fonts/'))) {
    const { version } = readJSON(path.join(root, 'node_modules/katex/package.json'))
    entries.set('KaTeX fonts', katexFonts(root, version))
  }
  if (problems.length > 0) throw new Error(`third-party licenses:\n${problems.sort().join('\n')}`)
  return [...entries.values()].sort((a, b) =>
    a.name === b.name ? a.version.localeCompare(b.version) : a.name < b.name ? -1 : 1,
  )
}

export function thirdPartyLicenses(): Plugin {
  let root = ''
  return {
    name: 'third-party-licenses',
    apply: 'build',
    configResolved(config) {
      root = config.root
    },
    generateBundle(_, bundle) {
      const moduleIds: string[] = []
      const assets: string[] = []
      for (const out of Object.values(bundle)) {
        if (out.type === 'chunk') moduleIds.push(...Object.keys(out.modules))
        else assets.push(...out.originalFileNames)
      }
      const list = collectLicenses({ root, moduleIds, assets })
      this.emitFile({ type: 'asset', fileName: OUTPUT, source: JSON.stringify(list) })
    },
  }
}
