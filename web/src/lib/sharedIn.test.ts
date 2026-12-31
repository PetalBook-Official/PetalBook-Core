// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { dropPiece, fileLine, pageText, textFromHtml } from './sharedIn'
import type { SharedItem } from './shell'

const item = (more: Partial<SharedItem>): SharedItem => ({ id: 'a', at: 0, checked: false, files: [], ...more })

afterEach(() => vi.unstubAllGlobals())

describe('the text of a page', () => {
  it('writes a link so that neither its title nor its address can end it', () => {
    expect(pageText(item({ url: 'https://example.org/a_(b)?q=<x>', title: 'A ] title\nof [two]' }))).toBe(
      '[A \\] title of \\[two\\]](<https://example.org/a_(b)?q=%3Cx%3E>)\n',
    )
  })

  it('takes a bare address, and adds none that the text has', () => {
    expect(pageText(item({ url: 'https://example.org/' }))).toBe('https://example.org/\n')
    expect(pageText(item({ text: 'see https://example.org/ now', url: 'https://example.org/' }))).toBe(
      'see https://example.org/ now\n',
    )
    // A text that is only an address counts as a link.
    expect(pageText(item({ text: 'https://example.org/x', title: 'X' }))).toBe('[X](<https://example.org/x>)\n')
    expect(pageText(item({ text: 'javascript:alert(1)', title: 'no' }))).toBe('javascript:alert(1)\n')
  })

  it('unifies line breaks and leaves what was typed', () => {
    expect(pageText(item({ text: '# a\r\n\r\n- b\r' }))).toBe('# a\n\n- b\n')
    expect(pageText(item({ text: '  \n' }))).toBe('')
    expect(pageText(item({ text: 'came' }), 'changed')).toBe('changed\n')
  })

  it('reads rich text for its words, and runs and loads nothing of it', () => {
    const fetched = vi.fn()
    const pictures = vi.fn()
    vi.stubGlobal('fetch', fetched)
    vi.stubGlobal('Image', pictures)
    const before = document.body.innerHTML
    const words = textFromHtml(
      '<style>p{color:red}</style><h1>Title</h1><p>one <b>two</b><br>three</p>' +
        '<script>window.ran = 1</script><img src="https://example.org/p.png" onerror="window.ran = 2">' +
        '<ul><li>a</li><li><a href="https://example.org/">link</a></li></ul><a href="javascript:x">bad</a>',
    )
    expect(words).toBe('Title\n\none two\nthree\n\n- a\n- link (https://example.org/)\n\nbad')
    expect((window as { ran?: number }).ran).toBeUndefined()
    expect(document.body.innerHTML).toBe(before)
    expect(fetched).not.toHaveBeenCalled()
    expect(pictures).not.toHaveBeenCalled()
  })

  it('names a file so that its name cannot end the line', () => {
    expect(fileLine('a](x).pdf', '/assets/a.pdf', false)).toBe('[a\\](x).pdf](</assets/a.pdf>)')
    expect(fileLine('p.q.png', '/assets/p.webp', true)).toBe('![p.q](</assets/p.webp>)')
  })
})

describe('what the drop area takes', () => {
  it('keeps a text as it is', () => {
    expect(dropPiece(item({ text: '  two\n' }))).toEqual({ kind: 'text', text: '  two\n' })
    expect(dropPiece(item({ text: ' \n' }))).toBeNull()
  })

  it('takes an address alone as a link with its title, cut at 200', () => {
    expect(dropPiece(item({ url: 'https://example.org/', title: `a\n${'b'.repeat(300)}` }))).toEqual({
      kind: 'link',
      url: 'https://example.org/',
      title: `a ${'b'.repeat(198)}`,
    })
    const long = `https://example.org/${'x'.repeat(2100)}`
    expect(dropPiece(item({ url: long }))).toEqual({ kind: 'text', text: long })
  })

  it('puts the address under a text that lacks it', () => {
    expect(dropPiece(item({ text: 'look\n', url: 'https://example.org/' }))).toEqual({
      kind: 'text',
      text: 'look\nhttps://example.org/',
    })
    expect(dropPiece(item({ text: 'at https://example.org/', url: 'https://example.org/' }))).toEqual({
      kind: 'text',
      text: 'at https://example.org/',
    })
  })
})
