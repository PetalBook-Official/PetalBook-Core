// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetPlaces } from '@/lib/navPlaces'
import type { FixtureServer } from '@/api/fixtures/server'
import { installDomShims, settle } from '@/testing/harness'
import { openApp, setWidth, type PhoneApp } from '@/testing/phoneApp'
import { PageHeading } from './PageHeading'

// A list on a phone has its name over the list, and in the capsule of the bar once that has scrolled away
// (docs/design/apps.md §7.6). Home's big title is its greeting, with the space's
// name in a capsule at the start of the bar
// (spaceCapsule.test); nothing stands in the middle of the bar.

beforeAll(installDomShims)

let app: PhoneApp | undefined
beforeEach(() => {
  localStorage.clear()
  forgetPlaces()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
})
afterEach(async () => {
  await app?.close()
  app = undefined
  window.history.replaceState(null, '', '/')
})

const base = (fx: FixtureServer) => `/s/${fx.data.spaces[0].info.id}`
const tag = (fx: FixtureServer) => fx.data.spaces[0].pages.flatMap((p) => p.meta.tags ?? [])[0]!

const LISTS: [string, (fx: FixtureServer) => string][] = [
  ['recent', (fx) => `${base(fx)}/recent`],
  ['a tag', (fx) => `${base(fx)}/t/${encodeURIComponent(String(tag(fx)))}`],
  ['a search', (fx) => `${base(fx)}/search?q=a`],
  ['a search of every space', (fx) => `${base(fx)}/search?q=a&scope=all`],
  ['tags', (fx) => `${base(fx)}/tags`],
  ['folders', (fx) => `${base(fx)}/folders`],
  ['spaces', () => '/spaces'],
  ['to-dos', () => '/todos'],
  ['drop', () => '/drop'],
  ['shared with me', () => '/shared'],
  ['check', (fx) => `${base(fx)}/check`],
  ['import', (fx) => `${base(fx)}/import`],
]

const heading = () => document.querySelector<HTMLElement>('[data-slot="page-heading"] h1')
const capsule = () => document.querySelector<HTMLElement>('header [data-slot="bar-page-title"]')
// The title's place takes what the actions leave, from the start: nothing puts it in the middle of the bar.
const centered = () => {
  const slot = document.querySelector('header [data-slot="bar-title"]')!.className.split(' ')
  return !slot.includes('flex-1') || slot.includes('justify-center')
}

describe('the name of a list on a phone', () => {
  it.each(LISTS)('is over the list and in the capsule, once as a heading (%s)', async (_, path) => {
    app = await openApp(path)
    await settle(() => heading() !== null && capsule() !== null, 'the name')
    expect(heading()!.textContent).not.toBe('')
    expect(capsule()!.textContent).toBe(heading()!.textContent)
    expect(document.querySelectorAll('h1')).toHaveLength(1)
    expect(centered()).toBe(false)
  })

  it.each([
    ['tags', (fx: FixtureServer) => `${base(fx)}/tags`],
    ['folders', (fx: FixtureServer) => `${base(fx)}/folders`],
    ['spaces', () => '/spaces'],
  ])('has the count under it and not in the bar (%s)', async (_, path) => {
    app = await openApp(path)
    await settle(() => document.querySelector('[data-slot="page-heading"] p') !== null, 'the count')
    const note = document.querySelector('[data-slot="page-heading"] p')!.textContent!
    const inBar = [...document.querySelectorAll('header span')].filter((s) => s.textContent === note)
    expect(inBar.every((s) => s.className.split(' ').includes('max-md:hidden'))).toBe(true)
  })

  it.each(LISTS)('is in the bar alone from 768 px (%s)', async (_, path) => {
    app = await openApp(path, { width: 768 })
    await settle(() => document.querySelector('header h1') !== null, 'the name')
    expect(heading()).toBeNull()
    expect(capsule()).toBeNull()
    expect(document.querySelectorAll('h1')).toHaveLength(1)
  })
})

describe('home on a phone', () => {
  const line = () => document.querySelector<HTMLElement>('[data-slot="home"] [data-slot="space-name"]')
  const space = () => document.querySelector<HTMLElement>('header [data-slot="space-capsule"]')

  it('has the greeting for its title and the space’s name in the bar alone, at its start', async () => {
    let name = ''
    app = await openApp((fx) => {
      name = fx.data.spaces[0].info.name
      return `${base(fx)}/`
    })
    await settle(() => space() !== null, 'the name')
    expect(line()).toBeNull()
    expect(space()!.textContent).toContain(name)
    expect(capsule()).toBeNull()
    expect(centered()).toBe(false)
    const titles = document.querySelectorAll('h1')
    expect(titles).toHaveLength(1)
    expect(titles[0]!.getAttribute('data-slot')).toBe('greeting')
  })

  it('has neither from 768 px, where the sidebar says which space it is', async () => {
    app = await openApp((fx) => `${base(fx)}/`, { width: 768 })
    await settle(() => document.querySelector('header h1') !== null, 'the title')
    expect(line()).toBeNull()
    expect(space()).toBeNull()
  })
})

describe('the room of a count that is still to come', () => {
  it('is there from the start, as tall as the line', async () => {
    const media = window.matchMedia
    setWidth(390)
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    const show = (note?: string, counted?: boolean) =>
      act(async () =>
        root.render(
          <PageHeading ref={null} note={note} counted={counted}>
            Tags
          </PageHeading>,
        ),
      )
    await show(undefined, true)
    expect(host.querySelector('h1')!.nextElementSibling!.className).toBe('h-4')
    await show('3 tags', true)
    expect(host.querySelector('h1')!.nextElementSibling!.textContent).toBe('3 tags')
    await show()
    expect(host.querySelector('h1')!.nextElementSibling).toBeNull()
    await act(async () => root.unmount())
    host.remove()
    window.matchMedia = media
  })
})
