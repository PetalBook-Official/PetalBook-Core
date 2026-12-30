// @vitest-environment jsdom
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { fadesUnder, useScrolledUnder } from './scrolledUnder'

it('asks how far a page is scrolled when it scrolls or is another one, not each time the bar is drawn', () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const boxes = [0, 7].map((y) => {
    const box = document.body.appendChild(document.createElement('div'))
    const asked = vi.fn(() => y)
    Object.defineProperty(box, 'scrollTop', { get: asked })
    return { box, asked }
  })
  function Bar({ at }: { at: number }) {
    const bar = useRef<HTMLElement>(null)
    useScrolledUnder(bar, () => ({ box: boxes[at]!.box, window: false }))
    return <header ref={bar} />
  }
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const draw = (at: number) => act(() => root.render(<Bar at={at} />))
  const under = () => host.firstElementChild!.hasAttribute('data-scrolled')
  draw(0)
  draw(0)
  expect(boxes[0]!.asked).toHaveBeenCalledOnce()
  expect(under()).toBe(false)
  draw(1)
  expect(under()).toBe(true)
  draw(1)
  expect(boxes[1]!.asked).toHaveBeenCalledOnce()
  boxes[1]!.box.dispatchEvent(new Event('scroll'))
  expect(boxes[1]!.asked).toHaveBeenCalledTimes(2)
  act(() => root.unmount())
  host.remove()
})

it('says nothing is under the search field of a menu while only the page behind the menu is scrolled', () => {
  const page = document.documentElement
  Object.defineProperty(page, 'scrollTop', { value: 300, configurable: true })
  const menu = document.body.appendChild(document.createElement('div'))
  menu.innerHTML = '<div><div class="head"></div><div class="list"></div></div>'
  const [head, list] = ['.head', '.list'].map((s) => menu.querySelector<HTMLElement>(s)!)
  const stop = fadesUnder(head!)
  expect(head!.hasAttribute('data-scrolled')).toBe(false)
  list!.scrollTop = 8
  list!.dispatchEvent(new Event('scroll'))
  expect(head!.hasAttribute('data-scrolled')).toBe(true)
  stop()
  menu.remove()
  Reflect.deleteProperty(page, 'scrollTop')
})
