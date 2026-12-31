// @vitest-environment jsdom
// Node's own module: the web app has no Node typings, and the test runs in Node.
// @ts-expect-error TS2591
import { readFileSync } from 'node:fs'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { closeEditorPage, installPageShims, openEditorPage } from '@/components/editor/editorPageKit'
import PropertyPanel from '@/components/editor/PropertyPanel'
import { click, mount, settle, type, type FxMounted } from '@/testing/harness'

// A page printed by the browser itself (the `@media print` block of index.css) has on paper what the page has, and no
// hint of what could be written where it has nothing. jsdom does not print: the rules of the block are asked which
// elements they match.

beforeAll(installPageShims)

let panel: FxMounted | undefined
afterEach(async () => {
  await closeEditorPage()
  await panel?.unmount()
  panel = undefined
})

// The rules of the print block, as selector and declarations.
function printRules(): [string, string][] {
  const css = (readFileSync('src/index.css', 'utf8') as string).replace(/\/\*[\s\S]*?\*\//g, '')
  const start = css.indexOf('@media print {')
  let depth = 0
  let end = start
  for (; end < css.length; end++) {
    if (css[end] === '{') depth++
    else if (css[end] === '}' && --depth === 0) break
  }
  const inner = css.slice(css.indexOf('{', start) + 1, end)
  return [...inner.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]])
}

const HIDDEN = () => printRules().filter(([s, d]) => /display:\s*none/.test(d) && !s.startsWith('@'))

function onPaper(el: Element | null): boolean {
  if (!el) throw new Error('not on the screen either')
  for (let at: Element | null = el; at; at = at.parentElement) {
    if (at.classList.contains('print:hidden')) return false
    if (HIDDEN().some(([selector]) => at.matches(selector))) return false
  }
  return true
}

// Whether the hint an empty line shows is taken away.
const noHint = (line: Element) =>
  printRules()
    .filter(([, d]) => /content:\s*none/.test(d))
    .some(([selector]) => line.matches(selector.replaceAll('::before', '')))

const $ = (selector: string) => document.querySelector(selector)

describe('a page with nothing filled in, on paper', () => {
  it('has no hint of a title, a subtitle, tags, sources, page information, an icon or the text', async () => {
    await openEditorPage('', 'owner', { title: '' })
    await settle(() => $('.pb-prose p.is-empty') !== null, 'the hint of the empty text')
    expect(onPaper($('textarea.pb-title'))).toBe(false)
    expect(onPaper($('textarea.pb-subtitle'))).toBe(false)
    const boxes = [...document.querySelectorAll('input[role="combobox"]')]
    expect(boxes).toHaveLength(2)
    for (const box of boxes) {
      expect(onPaper(box)).toBe(false)
      // (The whole row, with the mark before it.)
      expect(onPaper(box.closest('[role="group"]')!.querySelector('svg'))).toBe(false)
    }
    expect(onPaper($('[data-slot="edit-presets"]'))).toBe(false)
    expect(onPaper($('[data-slot="system-fields"] button'))).toBe(false)
    expect(onPaper($('[data-slot="add-icon"]'))).toBe(false)
    expect(noHint($('.pb-prose p.is-empty')!)).toBe(true)
  })
})

describe('a tag that is written and not taken yet, on paper', () => {
  it('is there', async () => {
    await openEditorPage('正文', 'owner', { title: '题' })
    const box = document.querySelectorAll<HTMLInputElement>('input[role="combobox"]')[0]!
    expect(onPaper(box)).toBe(false)
    await type(box, '甲')
    expect(onPaper(box)).toBe(true)
  })
})

describe('a page with everything filled in, on paper', () => {
  it('has all of it', async () => {
    await openEditorPage('正文', 'owner', { title: '题', subtitle: '副', tags: ['甲'], source: ['书'] })
    expect(onPaper($('textarea.pb-title'))).toBe(true)
    expect(onPaper($('textarea.pb-subtitle'))).toBe(true)
    for (const chip of ['甲', '书']) expect(onPaper($(`[role="group"] span[title="${chip}"]`))).toBe(true)
    // Page information that has been opened is content.
    await click($('[data-slot="system-fields"] button'))
    expect(onPaper($('[data-slot="system-fields"] [data-field="id"]'))).toBe(true)
  })
})

describe("a type's properties, on paper", () => {
  const TYPE = {
    title: '任务',
    fields: [
      { key: 'name', title: '名称', kind: 'text' },
      { key: 'due', title: '截止', kind: 'date' },
    ],
  }
  async function open(values: Record<string, unknown>) {
    panel = await mount(<PropertyPanel typeName="task" values={values} onChange={() => {}} readOnly={false} />, {
      fixtures: true,
      entries: (fx) => {
        fx.on()('PUT', '/types/task', TYPE)
        return ['/']
      },
    })
    await settle(() => $('[data-field="due"]') !== null, 'the types')
  }

  it('keeps the fields that have a value and leaves out the others', async () => {
    await open({ name: '一' })
    expect(onPaper($('[data-field="name"] input'))).toBe(true)
    expect(onPaper($('[data-field="due"] input'))).toBe(false)
  })

  it('is not there with no field filled in', async () => {
    await open({})
    expect(onPaper($('[data-slot="property-panel"] h2'))).toBe(false)
  })
})
