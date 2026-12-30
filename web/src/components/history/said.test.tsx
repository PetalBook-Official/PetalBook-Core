// A comparison says with a line beside a block that it moved or has another format, and in words only when they are
// asked for. The page reads as it does without them.

// Node's own module: the web app has no Node typings, and the test runs in Node.
// @ts-expect-error TS2591
import { readFileSync } from 'node:fs'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { diffVersions, kindsOf, quietDoc, withoutOldPlaces } from '@/diff'
import { t } from '@/i18n'
import { installDomShims, settle } from '@/testing/harness'
import { changeStops, DiffView } from './DiffView'
import { Legend } from './Legend'

installDomShims()
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let done: (() => Promise<void>) | undefined
afterEach(async () => {
  await done?.()
  done = undefined
})
const compare = (a: string, b: string) => diffVersions({ meta: {}, body: a }, { meta: {}, body: b })
async function show(node: React.ReactNode) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  done = async () => {
    await act(async () => root.unmount())
    host.remove()
  }
  await act(async () => root.render(node))
  return host
}
const view = (doc: ReturnType<typeof compare>['doc']) =>
  show(<DiffView doc={doc} label="x" onRendered={() => undefined} />)

const long = (c: string) => `${c}这一段很长，写的是图书馆里读到的东西和路上想到的事。`
const MOVED = [
  `${long('甲')}\n\n${long('乙')}\n\n${long('丙')}\n`,
  `${long('乙')}\n\n${long('丙')}\n\n${long('甲')}\n`,
] as const
const rows = (...names: string[]) => `| 事 | 谁 |\n| --- | --- |\n${names.map((n) => `| ${n} | 小周 |\n`).join('')}`

describe('what moved', () => {
  it('stands only where it is now, and is one change to count and to go to', async () => {
    const { doc, stats } = compare(...MOVED)
    const host = await view(doc)
    expect(host.textContent.match(/甲/g)).toHaveLength(1)
    const stops = changeStops(host)
    expect(stops).toHaveLength(1)
    expect(stops[0][0].textContent).toContain('甲')
    expect(stops[0][0].hasAttribute('data-diff-move')).toBe(true)
    // Nothing is green or red, so nothing was added or removed.
    expect(stats).toMatchObject({ changes: 1, inserted: 0, deleted: 0 })
  })

  it('is once in a table too', async () => {
    const [a, b, c] = ['三楼的大会议室和投影', '印刷要用的纸和墨', '花店里订的两束花']
    const { doc, stats } = compare(rows(a, b, c), rows(b, c, a))
    const host = await view(doc)
    expect(host.textContent.split(a)).toHaveLength(2)
    expect(host.querySelectorAll('tr')).toHaveLength(4)
    expect(stats.changes).toBe(1)
  })

  it('is a change of its own beside another', async () => {
    const [a, b, c] = ['三楼的大会议室和投影', '印刷要用的纸和墨', '花店里订的两束花']
    const { doc, stats } = compare(rows(a, b, c), rows(b, c, '新', a))
    expect(stats.changes).toBe(2)
    expect(changeStops(await view(doc)).map((s) => s.length)).toEqual([1, 1])
  })

  it('leaves no empty list or item behind', () => {
    const p = (text: string, attrs?: object) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text }] })
    const away = { diff: 'del', diffMove: true }
    const item = (...content: object[]) => ({ type: 'listItem', content })
    const list = (...content: object[]) => ({ type: 'bulletList', content })
    const doc = { type: 'doc', content: [list(item(p('a', away))), list(item(p('b', away), list(item(p('c')))))] }
    expect(withoutOldPlaces(doc)).toEqual({
      type: 'doc',
      content: [list(item({ type: 'paragraph' }, list(item(p('c')))))],
    })
  })
})

describe('what is said of a block', () => {
  it('is not written under it, and is read out', async () => {
    const css: string = readFileSync('src/index.css', 'utf8')
    expect(css).toContain('.pb-diff-bar')
    expect(css).not.toMatch(/content: *(?:attr\(title\)|var\(--diff-said)/)
    const host = await view(compare('## 题\n\n字\n', '### 题\n\n字\n').doc)
    const heading = host.querySelector<HTMLElement>('h3')!
    expect(heading.textContent).toBe('题')
    expect(heading.dataset.sr).toContain('二级标题')
  })

  it('shows where the mouse rests, on the block and on its line', async () => {
    const host = await view(compare('## 题\n\n字\n', '### 题\n\n字\n').doc)
    const words = t.history.formattedWasBlock(t.history.describe.heading(2))
    const tip = () => document.querySelector('[data-slot="tooltip-content"][data-open]')?.textContent
    const over = (el: Element, pointerType = 'mouse') =>
      act(async () => {
        el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType }))
      })
    await settle(() => host.querySelector('[data-bar]') !== null, 'the line')
    await over(host.querySelector('h3')!, 'touch')
    expect(tip()).toBeUndefined()
    for (const sel of ['h3', '[data-bar]']) {
      await over(host.querySelector(sel)!)
      await settle(() => tip() === words, 'the words')
      await over(host.querySelector('p')!)
      await settle(() => tip() === undefined, 'gone')
    }
  })
})

describe('the key', () => {
  const names = async (...[a, b, quiet]: [string, string, boolean?]) => {
    const { doc, header } = compare(a, b)
    const host = await show(<Legend kinds={kindsOf(quiet ? quietDoc(doc) : doc, header)} quiet={quiet} />)
    const out = [...host.querySelectorAll('li')].map((li) => li.textContent)
    await done!()
    done = undefined
    return out
  }
  const h = t.history
  it('has only the kinds that are there', async () => {
    expect(await names('一\n', '一\n\n二\n')).toEqual([h.added])
    expect(await names('一\n\n二\n', '一\n')).toEqual([h.removed])
    expect(await names('## 题\n', '### 题\n')).toEqual([h.formatted])
    expect(await names('字\n', '**字**\n')).toEqual([h.formatted])
    expect(await names(...MOVED)).toEqual([h.legendMoved])
    expect(await names('一\n', '一\n')).toEqual([])
  })
  it('leaves green and red out for a short look', async () => {
    expect(await names('一\n', '二\n', true)).toEqual([])
    expect(await names('## 题\n\n一\n', '### 题\n\n二\n', true)).toEqual([h.formatted])
    expect(await names(...MOVED, true)).toEqual([h.legendMoved])
  })
})
