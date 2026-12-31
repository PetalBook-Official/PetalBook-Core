// Turns a Simplified Chinese text into the Traditional Chinese of Taiwan. The words of words.txt come first, the
// longest one that fits; what is between them goes through OpenCC, characters only: its list of Taiwan's words is made
// for program code, and turns 权限 into 許可權 and 发布 into 釋出. A tool for writing texts: no part of it is in the app.

import { readFileSync } from 'node:fs'
import * as OpenCC from 'opencc-js/cn2t'
// @ts-expect-error The package has no types for its dictionaries: this one is `word word|word word|…`.
import twPhrases from 'opencc-js/dict/TWPhrases'

export type Words = ReadonlyMap<string, string>

const keyed = (word: string, key = '') => (key && `${key}: `) + word.replaceAll('_', ' ')

// The lines of words.txt: `Simplified = Traditional`, or a word alone that is kept as it is; # begins
// a comment and _ is a space. `key: ` before a word makes it the whole text of that key only.
export function parseWords(text: string): Map<string, string> {
  const words = new Map<string, string>()
  text.split('\n').forEach((line, i) => {
    const entry = line.replace(/#.*$/, '').trim()
    if (entry === '') return
    const [from = '', to = from, ...more] = entry
      .split('=')
      .map((s) => s.trim())
      .map((s) => s.replace(/^(?:(\w+):\s*)?(.*)$/, (_, key: string | undefined, word: string) => keyed(word, key)))
    if (from === '' || to === '' || more.length > 0) throw new Error(`words.txt:${i + 1}: not "word = word": ${line}`)
    if (words.has(from)) throw new Error(`words.txt:${i + 1}: ${from} is listed twice`)
    words.set(from, to)
  })
  return words
}

const opencc = OpenCC.Converter({ from: 'cn', to: 'tw' })

// Taiwan writes 「」 and 『』. An apostrophe of a Latin word (it’s) is none of them.
const quotes = (s: string) =>
  s
    .replaceAll('“', '「')
    .replaceAll('”', '」')
    .replaceAll('‘', '『')
    .replace(/(?<![A-Za-z])’/g, '』')

// `key` is the name a text has in its file, for a word whose sense its text alone does not say.
export type Convert = (text: string, key?: string) => string

/** `undecided` is given each piece that no word covers, as OpenCC converted it, and the text it is from. */
export function converter(words: Words, undecided?: (piece: string, text: string) => void): Convert {
  // The lengths of the words that begin with a character, longest first.
  const lengths = new Map<string, number[]>()
  for (const w of words.keys()) {
    const known = lengths.get(w[0]!) ?? []
    if (!known.includes(w.length))
      lengths.set(
        w[0]!,
        [...known, w.length].sort((a, b) => b - a),
      )
  }
  return (text, key) => {
    const whole = key && words.get(`${key}: ${text}`)
    if (whole) return whole
    let out = ''
    const plain = (piece: string) => {
      const converted = opencc(piece)
      undecided?.(converted, text)
      return converted
    }
    let from = 0
    let at = 0
    while (at < text.length) {
      const length = lengths.get(text[at]!)?.find((n) => words.has(text.slice(at, at + n)))
      if (length === undefined) {
        at++
        continue
      }
      out += plain(text.slice(from, at)) + words.get(text.slice(at, at + length))!
      at += length
      from = at
    }
    return quotes(out + plain(text.slice(from)))
  }
}

export const words: Words = parseWords(readFileSync(new URL('./words.txt', import.meta.url), 'utf8'))
export const toTaiwan = converter(words)

// OpenCC's own list of what the mainland says and Taiwan does not. It is not used to convert, only to point out a word
// that words.txt has nothing to say about.
const mainland = new Map((twPhrases as string).split('|').map((pair) => pair.split(' ') as [string, string]))
const longest = Math.max(...[...mainland.keys()].map((w) => w.length))

export interface Leftover {
  word: string
  // What OpenCC would say, which is often the word of a developer and not of an interface.
  taiwan: string
}

export function leftovers(piece: string): Leftover[] {
  const out: Leftover[] = []
  for (let at = 0; at < piece.length;) {
    let n = Math.min(longest, piece.length - at)
    while (n > 0 && !mainland.has(piece.slice(at, at + n))) n--
    const word = piece.slice(at, at + n)
    const taiwan = mainland.get(word)
    if (taiwan && taiwan !== word) out.push({ word, taiwan })
    at += n || 1
  }
  return out
}
