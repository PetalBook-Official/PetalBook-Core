// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { NoticeText } from './NoticeText'

const render = (html: string) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <NoticeText html={html} />
    </MemoryRouter>,
  )

describe('the text of an announcement', () => {
  it('builds the elements of the contract and no others, with no attribute of theirs', () => {
    const out = render(
      '<h2 onclick="x()">A</h2><p style="color:red">b <strong>c</strong><br><em>d</em></p><ol start="3"><li><code>e</code></li></ol>' +
        '<script>alert(1)</script><img src="x" onerror="y"><div id="z">kept words</div>',
    )
    expect(out).not.toMatch(/onclick|onerror|style=|<script|alert|<img|<div id/)
    for (const want of ['<h2', '<strong', '<br/>', '<em', '<ol class=', 'start="3"', '<code', 'kept words'])
      expect(out).toContain(want)
  })

  it('opens a link outside the app safely, one inside it in place, and drops any other address', () => {
    const out = render(
      '<p><a href="https://example.com/x">out</a><a href="/settings">in</a><a href="javascript:x()">js</a><a href="//evil">two</a></p>',
    )
    expect(out).toContain('href="https://example.com/x" target="_blank" rel="noopener noreferrer"')
    expect(out).toContain('href="/settings"')
    expect(out).not.toMatch(/javascript:|evil/)
    expect(out).toContain('two')
  })
})
