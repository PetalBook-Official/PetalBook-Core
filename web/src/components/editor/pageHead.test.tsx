// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { keys, noteMade } from '@/api/hooks'
import type { Page } from '@/api/types'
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

  it('is that it has no title, where a listing says so, and what it was made with before one does', () => {
    const untitled = { id: 'P1', folder: '/notes', untitled: true }
    expect(knownPage(client([[...keys.space('a'), 'x'], [untitled]]), 'a', 'P1')).toEqual({ ...untitled, title: '' })
    noteMade('a', { id: 'P3', folder: '/notes', meta: { title: 'New', icon: 'box' } } as unknown as Page)
    expect(knownPage(client(), 'a', 'P3')).toMatchObject({ folder: '/notes', title: 'New', icon: 'box' })
    expect(knownPage(client(), 'b', 'P3')).toBeUndefined()
    const renamed = client([[...keys.space('a'), 'x'], [{ id: 'P3', folder: '/notes', title: 'Renamed' }]])
    expect(knownPage(renamed, 'a', 'P3')!.title).toBe('Renamed')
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

  it('has the title in the place of the first bar, and the row above it as it was given', () => {
    const bars = draw()
    expect(bars.querySelector('.pb-title')).toBeNull()
    expect(bars.querySelector('.h-9')).not.toBeNull()
    act(() => root!.unmount())
    const el = draw({ row: <p id="row" />, writes: true, title: <p className="pb-title">Moving house</p> })
    expect(el.querySelector('.pb-title')!.textContent).toBe('Moving house')
    expect(el.querySelector('.pb-title')!.previousElementSibling!.id).toBe('row')
  })
})
