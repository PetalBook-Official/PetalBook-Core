// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { keys } from '@/api/hooks'
import { EditorSkeleton } from '@/components/skeletons'
import { knownPage } from './PageHead'

// What a page that is on its way shows before it has been read.

const client = (...lists: [readonly unknown[], unknown][]) => {
  const qc = new QueryClient()
  for (const [key, data] of lists) qc.setQueryData(key, data)
  return qc
}
const page = { id: 'P1', folder: '/notes', title: 'Moving house', icon: 'box' }

describe('what is known of a page', () => {
  it('is what a list, however deep, or a search over every space has said', () => {
    expect(knownPage(client([[...keys.space('a'), 'list'], { pages: [{ items: [page] }] }]), 'a', 'P1')).toEqual(page)
    expect(knownPage(client([['search', 'all', 'moving'], { hits: [page] }]), 'a', 'P1')).toEqual(page)
  })

  it('is the one with a title, where another says only its folder', () => {
    const qc = client([[...keys.space('a'), 'x'], { id: 'P1', folder: '/notes' }], [[...keys.space('a'), 'y'], [page]])
    expect(knownPage(qc, 'a', 'P1')).toEqual(page)
  })

  it('is nothing of another space or another page', () => {
    const qc = client([[...keys.space('b'), 'list'], [page]])
    expect(knownPage(qc, 'a', 'P1')).toBeUndefined()
    expect(knownPage(qc, 'b', 'P2')).toBeUndefined()
  })
})

describe('its placeholder', () => {
  let root: Root | null = null
  const draw = (head?: Parameters<typeof EditorSkeleton>[0]['head']) => {
    const el = document.body.appendChild(document.createElement('div'))
    root = createRoot(el)
    act(() => root!.render(<EditorSkeleton head={head} />))
    return el.querySelector('[data-skeleton="editor"]')!
  }
  afterEach(() => {
    act(() => root?.unmount())
    document.body.innerHTML = ''
  })

  it('has the title in the place of the first bar, and the row above it only where the page has one', () => {
    const bars = draw()
    expect(bars.querySelector('.pb-title')).toBeNull()
    act(() => root!.unmount())
    for (const row of [true, false]) {
      const el = draw({ row, title: <p className="pb-title">Moving house</p> })
      expect(el.querySelector('.pb-title')!.textContent).toBe('Moving house')
      expect(el.querySelector('.pb-title')!.previousElementSibling?.className === 'h-9').toBe(row)
      act(() => root!.unmount())
    }
  })
})
