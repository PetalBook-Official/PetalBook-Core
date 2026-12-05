import { describe, expect, it } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { draftLabelKey, invalidateDraftLabels, keys } from './hooks'
import { pageLabel } from './pageLabel'

// The server's rule (page.Label in the engine): the title, else the plain text of the first line that has text, cut to
// 30 characters with an ellipsis.
describe('the label of a page', () => {
  it.each([
    ['a plain line', 'Hello world\nmore', 'Hello world'],
    ['blank lines first', '\n\n  \nHello', 'Hello'],
    ['a heading', '## Heading\ntext', 'Heading'],
    ['a rule, then text', '---\nAfter the rule', 'After the rule'],
    ['a code fence is not text, its code is', '```go\nfunc main() {}\n```\nafter', 'func main() {}'],
    ['an empty fence', '```\n```\nafter', 'after'],
    ['an image with no alt text', '![](a.png)\nCaption', 'Caption'],
    ['an image with alt text', '![A cat](a.png)', 'A cat'],
    ['an html comment', '<!-- note -->\nVisible', 'Visible'],
    ['a table separator', '|---|---|\nCell', 'Cell'],
    ['a table row', '| a | b |\n|---|---|', 'a b'],
    ['emphasis and links', '**Bold** and [a link](http://x) and `code`', 'Bold and a link and code'],
    ['a snake_case word', 'my_var_name', 'my_var_name'],
    ['an entity', 'Fish &amp; chips', 'Fish & chips'],
    ['a list item', '- [x] done thing', 'done thing'],
    ['a quote', '> quoted', 'quoted'],
    ['a long line', 'abcdefghij'.repeat(5), 'abcdefghij'.repeat(3) + '…'],
    ['nothing', '\n---\n\n', ''],
  ])('%s', (_name, body, want) => {
    expect(pageLabel('', body)).toBe(want)
  })

  it('is the title when there is one', () => {
    expect(pageLabel('  Title ', 'body')).toBe('Title')
  })
})

describe('the key of a draft that names its page', () => {
  const key = (body: string, title?: string) => draftLabelKey(title === undefined ? {} : { title }, body)

  it('does not change when what is typed does not change the label', () => {
    expect(key('---\nHello\nmore')).toBe(key('---\nHello\nother'))
    expect(key('![](a.png)\nHello')).toBe(key('<!-- x -->\nHello'))
    expect(key('x'.repeat(40))).toBe(key('x'.repeat(60)))
    expect(key('```\ncode\n```')).toBe(key('```\ncode\n```\ntail'))
  })

  it('changes when the label does', () => {
    expect(key('---\nHello')).not.toBe(key('---\nHellos'))
    expect(key('```\ncode\n```')).not.toBe(key('```\ncodes\n```'))
    expect(key('|---|\nA')).not.toBe(key('|---|\nB'))
    expect(key('body', 'Title')).not.toBe(key('body'))
  })
})

describe('a draft that renames a page', () => {
  it('reads the links and the backlinks of pages again, with the listings', async () => {
    const qc = new QueryClient()
    const stale = (k: readonly unknown[]) => qc.getQueryState(k)!.isInvalidated
    const ks = [keys.links('s', 'p'), keys.backlinks('s', 'p'), keys.favorites('s'), keys.list('s', {})]
    for (const k of ks) qc.setQueryData(k, {})
    const groups = keys.groups('s', {} as never)
    qc.setQueryData(groups, {})
    await invalidateDraftLabels(qc, 's')
    for (const k of ks) expect(stale(k)).toBe(true)
    expect(stale(groups)).toBe(false)
  })
})
