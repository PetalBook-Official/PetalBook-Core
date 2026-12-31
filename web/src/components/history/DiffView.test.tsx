import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { installDomShims, settle } from '@/testing/harness'
import { markdownToDoc } from '@/markdown'
import { changeStops, DiffView } from './DiffView'

installDomShims()
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// Diagrams are not drawn under jsdom.
vi.mock('@/components/editor/code/mermaidRender', () => ({ renderDiagram: () => new Promise<string>(() => undefined) }))

describe('DiffView images', () => {
  it('draws images from the mapped address, relative ones from the folder of the page', async () => {
    const doc = markdownToDoc('![a](/assets/01X/a.png)\n\n![b](b.png)\n\n![c](https://example.com/c.png)\n')
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () => {
      root.render(<DiffView doc={doc} label="x" onRendered={() => undefined} space="default" folder="notes" />)
    })
    const srcs = Array.from(host.querySelectorAll('img:not(.ProseMirror-separator)')).map((i) => i.getAttribute('src'))
    expect(srcs).toEqual([
      '/api/spaces/default/files/assets/01X/a.png',
      '/api/spaces/default/files/notes/b.png',
      'https://example.com/c.png',
    ])
    await act(async () => root.unmount())
    host.remove()
  })
})

describe('DiffView code blocks', () => {
  it('draw colors, the language and a diagram like the page does, and mark a code block that is new', async () => {
    const { diffVersions } = await import('@/diff')
    const { loadHighlighter } = await import('@/components/editor/code/highlighter')
    await loadHighlighter()
    const result = diffVersions(
      { meta: {}, body: '正文\n' },
      { meta: {}, body: '正文\n\n```js\nconst a = 1\n```\n\n```mermaid\ngraph TD\nA-->B\n```\n' },
    )
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    await act(async () => {
      root.render(<DiffView doc={result.doc} label="x" onRendered={() => undefined} />)
    })
    const blocks = Array.from(host.querySelectorAll('.pb-code'))
    expect(blocks).toHaveLength(2)
    // The change marks of the block are on the box that draws it.
    expect(blocks.every((b) => b.getAttribute('data-diff') === 'ins')).toBe(true)
    expect(blocks[0].textContent).toContain('JavaScript')
    expect(blocks[0].querySelector('.hljs-keyword')?.textContent).toBe('const')
    // Read-only: a label, not a picker; copy and the diagram switch remain.
    expect(host.querySelector('[aria-label^="代码语言"]')).toBeNull()
    expect(blocks[1].querySelector('.pb-diagram')).not.toBeNull()
    expect(blocks[1].querySelector('[aria-label="复制代码"]')).not.toBeNull()
    await act(async () => root.unmount())
    host.remove()
  })

  const shown = async (older: string, newer: string) => {
    const { diffVersions } = await import('@/diff')
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const { doc } = diffVersions({ meta: {}, body: older }, { meta: {}, body: newer })
    await act(async () => root.render(<DiffView doc={doc} label="x" onRendered={() => undefined} />))
    return {
      host,
      done: async () => {
        await act(async () => root.unmount())
        host.remove()
      },
    }
  }

  // Every line as it is read, with the sign of its ground.
  const drawn = (host: HTMLElement) => {
    const code = host.querySelector('.pb-code code')!
    const lines = ['']
    const walk = (n: Node) => {
      if (n instanceof HTMLElement && n.classList.contains('pb-diff-line'))
        lines[lines.length - 1] += n.dataset.line === 'ins' ? '+' : '-'
      else if (n.nodeType === Node.TEXT_NODE) {
        const [head, ...rest] = n.textContent!.split('\n')
        lines[lines.length - 1] += head
        lines.push(...rest)
      } else n.childNodes.forEach(walk)
    }
    walk(code)
    return lines
  }

  it.each([
    ['a line at the end', 'a\nb', 'a\nb\nc', ['a', 'b', '+c']],
    ['the last line', 'a\nb', 'a\nc', ['a', '-b', '+c']],
    ['the first line', 'a\nb', 'c\nb', ['-a', '+c', 'b']],
    ['lines at the end that are gone', 'a\nb\nc', 'a', ['a', '-b', '-c']],
    ['an empty line at the end', 'a', 'a\n', ['a', '+']],
    ['an empty line at the end that is gone', 'a\n', 'a', ['a', '-']],
    ['an empty line at the start', 'a', '\na', ['+', 'a']],
    ['an empty line that stayed at the start', '\na', '\nb\na', ['', '+b', 'a']],
    ['an empty line and another', 'k\nx', 'k\n\ny', ['k', '-x', '+', '+y']],
  ])('mark %s in the frame, each line once', async (_, older, newer, want) => {
    const { host, done } = await shown('```\n' + older + '\n```\n', '```\n' + newer + '\n```\n')
    expect(host.querySelectorAll('.pb-code')).toHaveLength(1)
    expect(host.querySelector('.pb-code')!.hasAttribute('data-diff')).toBe(false)
    expect(drawn(host)).toEqual(want)
    await done()
  })

  it('are one place to go to for lines that changed together, said once', async () => {
    const { host, done } = await shown('```\na\nb\n```\n', '```\na\nx\ny\nz\nb\n```\n')
    expect(host.querySelectorAll('.pb-diff-line')).toHaveLength(3)
    expect(host.querySelectorAll('ins')).toHaveLength(1)
    expect(changeStops(host)).toHaveLength(1)
    await done()
    const other = await shown('```\nk\na\nb\n```\n', '```\nk\nc\nd\n```\n')
    expect(changeStops(other.host).map((s) => s.length)).toEqual([2])
    await other.done()
  })

  it('mark lines of several people, and dim those of the others also when it starts with one chosen', async () => {
    const by = (editor: number) => ({ editor, color: editor, who: `E${editor}`, at: '2026-12-01T00:00:00Z' })
    const code = (text: string, editor?: number) => ({
      type: 'text',
      text,
      ...(editor === undefined ? {} : { marks: [{ type: 'diffIns', attrs: by(editor) }] }),
    })
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    const doc = {
      type: 'doc',
      content: [
        { type: 'codeBlock', content: [code('a'), code('\nb', 0), code('\nc', 1)] },
        {
          type: 'codeBlock',
          attrs: { diff: 'ins', diffBy: JSON.stringify({ ...by(0), name: 'E0' }) },
          content: [{ type: 'text', text: 'x' }],
        },
      ],
    }
    await act(async () => root.render(<DiffView doc={doc} label="x" editor={1} onRendered={() => undefined} />))
    expect(drawn(host)).toEqual(['a', '+b', '+c'])
    const dim = () => [...host.querySelectorAll('.pb-diff-line')].map((e) => e.hasAttribute('data-dim'))
    await settle(() => host.querySelectorAll('.pb-code')[1].hasAttribute('data-dim'), 'the block of the other')
    expect(dim()).toEqual([true, false])
    await act(async () => root.unmount())
    host.remove()
  })

  it('copy only what is there now, and have no button when they are gone', async () => {
    const copied = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copied } })
    const some = await shown('```\na\nb\n```\n', '```\na\nc\n```\n')
    await act(async () => some.host.querySelector<HTMLElement>('[aria-label="复制代码"]')!.click())
    expect(copied).toHaveBeenCalledWith('a\nc')
    await some.done()
    const gone = await shown('正文\n\n```\na\n```\n', '正文\n')
    expect(gone.host.querySelector('.pb-code[data-diff="del"]')).not.toBeNull()
    expect(gone.host.querySelector('[aria-label="复制代码"]')).toBeNull()
    await gone.done()
  })

  it('has one line beside each block that changed as a whole, none for a rule or a cell', async () => {
    const { host, done } = await shown('正文\n\n## 题\n', '正文\n\n### 题\n\n- 甲\n- 乙\n\n---\n')
    const bars = () => [...host.querySelectorAll<HTMLElement>('[data-bar]')].map((b) => b.dataset.bar)
    await settle(() => bars().length > 0, 'the lines are drawn')
    expect(bars()).toEqual(['fmt', 'ins'])
    await done()
  })
})
