import { describe, expect, it } from 'vitest'
import { docToMarkdown, markdownToDoc } from './index'

const saved = (text: string) => docToMarkdown(markdownToDoc(text))

describe('a footnote label', () => {
  it.each(['1', 'n_1', '注', 'r&d', 'a&amp;b', 'a\\*b', 'x*y', 'a\\_b', 'c\\\\', 'a|b', 'a~b', 'a<b>'])(
    'is written as it was read: %s',
    (label) => {
      const text = `See[^${label}] this.\n\n[^${label}]: The *text*.\n\n    More of it.\n`
      expect(saved(text)).toBe(text)
      expect(saved(saved(text))).toBe(text)
    },
  )

  it('is kept in a table cell, where a pipe is escaped', () => {
    const text = '| a |\n| --- |\n| x[^r&d] y[^p\\|q] |\n\n[^r&d]: One.\n\n[^p\\|q]: Two.\n'
    expect(saved(text)).toBe(text)
  })
})
