// Finds the Chinese texts of a source file and replaces them, and nothing else: keys, code, placeholders, comments and
// addresses stay as they are, byte for byte. A file that is zh-CN alone gets a twin; a file that has the languages side
// by side (JSON, and tables in TypeScript) gets a zh-TW entry after each zh-CN one.

import path from 'node:path'
import ts from 'typescript'
import type { Convert } from './convert.ts'

interface Edit {
  start: number
  end: number
  text: string
}

const apply = (source: string, edits: Edit[]) =>
  edits.sort((a, b) => b.start - a.start).reduce((out, e) => out.slice(0, e.start) + e.text + out.slice(e.end), source)

// How the languages are named, in values, keys and file names.
const TAGS: Record<string, string> = { 'zh-CN': 'zh-TW', zh_CN: 'zh_TW', 'zh-Hans': 'zh-Hant' }
const identifier = (name: string) => name.replace(/([zZ]h)CN$/, '$1TW')

/** Where the twin of a zh-CN file goes; '' for a file that is not of one language. */
export function twinPath(file: string): string {
  const out = file
    .split(path.sep)
    .map((part) => {
      // Android: b+zh+Hant is what readers in Taiwan, Hong Kong and Macao all get.
      if (part === 'values-zh' || part === 'values-zh-rCN') return 'values-b+zh+Hant'
      return part.replace(/zh-CN|zh_CN|zh-Hans/g, (tag) => TAGS[tag]!).replace(/zh_cn/g, 'zh_tw')
    })
    .join(path.sep)
  return out === file ? '' : out
}

/** The zh-CN file a twin is written from; '' for a file that is no twin. */
export function sourcePath(file: string): string {
  const out = file
    .replaceAll('values-b+zh+Hant', 'values-zh')
    .replace(/zh-TW|zh_TW|zh-Hant/g, (tag) => Object.keys(TAGS).find((from) => TAGS[from] === tag)!)
    .replaceAll('zh_tw', 'zh_cn')
  return out === file ? '' : out
}

export const READABLE = ['.ts', '.tsx', '.json', '.go', '.xml', '.txt']

// A text as it stands in the source, its quotation marks left out. An escaped Chinese character would stay Simplified
// without a word, so there must be none.
function text(raw: string, convert: Convert, key?: string): string {
  if (raw in TAGS) return TAGS[raw]!
  if (/(?<!\\)(\\\\)*\\u\{?[4-9][0-9a-f]{3}/i.test(raw)) throw new Error(`Chinese written as an escape: ${raw}`)
  return convert(raw, key)
}

// The texts under a node of TypeScript or JSON. `names` is for a twin, whose own names and imports are renamed too.
function edits(file: ts.SourceFile, root: ts.Node, convert: Convert): Edit[] {
  const out: Edit[] = []
  const inside = (node: ts.Node, before: number, after: number) => {
    const [start, end] = [node.getStart(file) + before, node.end - after]
    const raw = file.text.slice(start, end)
    const owner = ts.isPropertyAssignment(node.parent) ? node.parent.name : undefined
    const key = owner && (ts.isIdentifier(owner) || ts.isStringLiteralLike(owner)) ? owner.text : undefined
    out.push({ start, end, text: text(raw, convert, key) })
  }
  const visit = (node: ts.Node): void => {
    if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const from = node.moduleSpecifier
      if (from) {
        const raw = from.getText(file)
        out.push({ start: from.getStart(file), end: from.end, text: raw.replace(/zh-CN/g, 'zh-TW') })
      }
    } else if (ts.isStringLiteralLike(node)) {
      inside(node, 1, 1)
      return
    } else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node)) inside(node, 1, 2)
    else if (ts.isTemplateTail(node)) inside(node, 1, 1)
    else if (ts.isRegularExpressionLiteral(node)) inside(node, 0, 0)
    else if (ts.isIdentifier(node)) {
      const name = identifier(node.text)
      if (name !== node.text) out.push({ start: node.getStart(file), end: node.end, text: name })
    }
    ts.forEachChild(node, (child) => {
      const parent = child.parent as { name?: ts.Node }
      const isKey = parent.name === child && (ts.isStringLiteralLike(child) || ts.isPropertyAssignment(child.parent))
      const isModule = child === (node as { moduleSpecifier?: ts.Node }).moduleSpecifier
      if (!isKey && !isModule) visit(child)
    })
  }
  visit(root)
  return out
}

const parse = (name: string, source: string): ts.SourceFile => {
  const file =
    name.endsWith('.ts') || name.endsWith('.tsx')
      ? ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true)
      : ts.parseJsonText(name, source)
  const wrong = (file as { parseDiagnostics?: ts.Diagnostic[] }).parseDiagnostics ?? []
  if (wrong.length > 0) throw new Error(`${name}: ${ts.flattenDiagnosticMessageText(wrong[0]!.messageText, ' ')}`)
  if (!file.statements[0]?.parent) setParents(file)
  return file
}

const setParents = (node: ts.Node): void =>
  ts.forEachChild(node, (child) => {
    ;(child as { parent: ts.Node }).parent = node
    setParents(child)
  })

// A table with an entry for zh-CN gets one for zh-TW right after it, or has the one it has brought up to date.
function beside(name: string, source: string, convert: Convert): string {
  const file = parse(name, source)
  const out: Edit[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      const entries = node.properties.filter(ts.isPropertyAssignment)
      const keyOf = (p: ts.PropertyAssignment) => (ts.isStringLiteralLike(p.name) ? p.name.text : '')
      const from = entries.find((p) => keyOf(p) in TAGS)
      if (from) {
        const tag = TAGS[keyOf(from)]!
        const base = from.initializer.getStart(file)
        const value = apply(
          file.text.slice(base, from.initializer.end),
          edits(file, from.initializer, convert).map((e) => ({ ...e, start: e.start - base, end: e.end - base })),
        )
        const known = entries.find((p) => keyOf(p) === tag)
        if (known) out.push({ start: known.initializer.getStart(file), end: known.initializer.end, text: value })
        else {
          const key = from.name.getStart(file)
          const space = file.text.slice(from.getFullStart(), key).match(/\s*$/)![0]
          const head = file.text.slice(key, base).replace(keyOf(from), tag)
          out.push({ start: from.end, end: from.end, text: `,${space}${head}${value}` })
        }
        return
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return apply(source, out)
}

// Go, by its tokens: comments, strings, runes and words. A string before a colon is a key or a case.
const GO = /\/\/.*|\/\*[^]*?\*\/|"(?:[^"\\\n]|\\.)*"|`[^`]*`|'(?:[^'\\\n]|\\.)+'|\w+/g
const go = (source: string, convert: Convert) =>
  source.replace(GO, (token, at: number) => {
    if (token.startsWith('/')) return token
    if (/^\w/.test(token)) return identifier(token)
    if (/^\s*:(?!=)/.test(source.slice(at + token.length))) return token
    return token[0] + text(token.slice(1, -1), convert) + token.at(-1)
  })

// Android's strings: what stands between tags. Comments and CDATA marks stay.
const xml = (source: string, convert: Convert) =>
  source.replace(/<!--[^]*?-->|<!\[CDATA\[|<[^>]*>|[^<]+/g, (part) => (part.startsWith('<') ? part : convert(part)))

const HEADER = (from: string) =>
  `// Written from ${from} by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.\n\n`

/** What the zh-TW side of a file is: its twin, or the file itself with its zh-TW entries. */
export function transform(file: string, source: string, convert: Convert): string {
  const extension = path.extname(file)
  const twin = twinPath(file) !== ''
  if (!twin) {
    if (['.json', '.xcstrings', '.ts', '.tsx'].includes(extension)) return beside(file, source, convert)
    throw new Error(`${file}: its name does not say zh-CN, and ${extension} files have no entries by language`)
  }
  switch (extension) {
    case '.ts':
    case '.tsx': {
      const parsed = parse(file, source)
      return HEADER(path.basename(file)) + apply(source, edits(parsed, parsed, convert))
    }
    case '.json': {
      const parsed = parse(file, source)
      return apply(source, edits(parsed, parsed, convert))
    }
    case '.go':
      return HEADER(path.basename(file)) + go(source, convert)
    case '.xml':
      return xml(source, convert)
    case '.txt':
      return convert(source)
    default:
      throw new Error(`${file}: no way to read ${extension} files`)
  }
}
