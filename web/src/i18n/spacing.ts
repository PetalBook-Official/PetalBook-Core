// A name a person gave, inside a Chinese sentence: a space between Chinese and a Latin letter or a digit, none where the
// name's own edge is Chinese or punctuation, and none beside the punctuation of the sentence (docs/design/copy.zh-CN.md).
const TIGHT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}\p{P}\s]/u
const MARK = /[\p{P}\s]/u

export function withName(before: string, name: string, after: string): string {
  const edge = (of: string | undefined, beside: string | undefined) =>
    of !== undefined && beside !== undefined && !TIGHT.test(of) && !MARK.test(beside) ? ' ' : ''
  const [b, n, a] = [[...before], [...name], [...after]]
  return before + edge(n[0], b.at(-1)) + name + edge(n.at(-1), a[0]) + after
}
