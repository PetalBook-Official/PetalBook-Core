// Texts that a save must not damage: what is written reads back as the same document, and a second save writes the
// same text again. Each case stands alone and in every container that can hold it.

import { describe, expect, it } from 'vitest'
import type { DocJSON } from './types'
import { fromMarkdown, normalize, toMarkdown } from './testHarness'

type Child = string | DocJSON
const inline = (c: Child[]) => c.map((x) => (typeof x === 'string' ? { type: 'text', text: x } : x))
const p = (...c: Child[]): DocJSON => ({ type: 'paragraph', ...(c.length ? { content: inline(c) } : {}) })
const doc = (...content: DocJSON[]): DocJSON => ({ type: 'doc', content })

// Writes the document, and checks that nothing changes when it is read and written again.
function saved(document: DocJSON): string {
  const written = toMarkdown(document)
  expect(fromMarkdown(written)).toEqual(normalize(document))
  expect(toMarkdown(fromMarkdown(written))).toBe(written)
  return written
}

describe('an email address that Markdown takes only without angle brackets', () => {
  const long = `a@${'x'.repeat(64)}.com`
  const mail = (address: string, ...marks: string[]): DocJSON => ({
    type: 'text',
    text: address,
    marks: [{ type: 'link', attrs: { href: `mailto:${address}`, title: null } }, ...marks.map((type) => ({ type }))],
  })
  const bold = (text: string): DocJSON => ({ type: 'text', text, marks: [{ type: 'bold' }] })

  it.each(['root@web_1.local', 'a@b-.com', 'git@.git', long])('%s stays as it is in the file', (address) => {
    for (const text of [
      address,
      `Ask ${address}, or ${address}.`,
      `(${address})`,
      `邮箱：${address}。`,
      `mailto:${address}`,
      `xmpp:${address}`,
      `- ${address}`,
      `- [ ] ${address}`,
      `> ${address}`,
      `# ${address}`,
      `| a |\n| --- |\n| ${address} |`,
      `x[^1]\n\n[^1]: ${address}`,
      `**Ask ${address}** now`,
    ]) {
      const document = fromMarkdown(text)
      expect(JSON.stringify(document)).toContain(`"mailto:${address}"`)
      expect(saved(document)).toBe(`${text}\n`)
    }
  })

  it('is written with its target where the bare form would not read back as this link', () => {
    const link = '[a@b_c.com](mailto:a@b_c.com)'
    const a = mail('a@b_c.com')
    expect(saved(doc(p('x', a)))).toBe(`x${link}\n`)
    expect(saved(doc(p(a, 'x')))).toBe(`${link}x\n`)
    expect(saved(doc(p(a, '.org')))).toBe(`${link}.org\n`)
    expect(saved(doc(p('n/', a)))).toBe(`n/${link}\n`)
    expect(saved(doc(p({ type: 'mathInline', attrs: { value: 'x', display: false } }, mail('1@b_c.com'))))).toBe(
      '$x$[1@b_c.com](mailto:1@b_c.com)\n',
    )
    expect(saved(doc(p(bold('x'), a)))).toBe(`**x**${link}\n`)
    expect(saved(doc(p(a, { type: 'image', attrs: { src: 's', alt: 'i', title: null } })))).toBe(`${link}![i](s)\n`)
    // An underscore first would open emphasis.
    expect(saved(doc(p(mail('_x@y_.org'))))).toMatch(/^\[.*\]\(mailto:_x@y_.org\)\n$/)
    // Not an address at all: "<ann>" would be an HTML tag.
    expect(saved(doc(p(mail('ann'))))).toBe('[ann](mailto:ann)\n')
    expect(saved(doc(p(mail('b'))))).toBe('[b](mailto:b)\n')
  })

  it('leaves other addresses as they were written before', () => {
    expect(saved(fromMarkdown('Ask a@b.com now'))).toBe('Ask <a@b.com> now\n')
    expect(saved(doc(p(mail('a@b_c.com', 'bold'))))).toBe('[**a@b_c.com**](mailto:a@b_c.com)\n')
  })

  it('does not add to a file that already has brackets too many', () => {
    const once = saved(fromMarkdown('<<root@web_1.local>>'))
    expect(once.replaceAll('\\', '')).toBe('<<root@web_1.local>>\n')
  })
})
