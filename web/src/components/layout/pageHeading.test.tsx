// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetPlaces } from '@/lib/navPlaces'
import type { FixtureServer } from '@/api/fixtures/server'
import { installDomShims, settle } from '@/testing/harness'
import { openApp, type PhoneApp } from '@/testing/phoneApp'

// A list on a phone has its name over the list, and in the capsule of the bar once that has scrolled away
// (docs/design/apps.md §7.6). Only home has its name in the middle of the bar.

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
  ['check', (fx) => `${base(fx)}/check`],
  ['import', (fx) => `${base(fx)}/import`],
]

const heading = () => document.querySelector<HTMLElement>('[data-slot="page-heading"] h1')
const capsule = () => document.querySelector<HTMLElement>('header [data-slot="bar-page-title"]')
const centered = () => document.querySelector('header[data-fold]')!.hasAttribute('data-centered')

describe('the name of a list on a phone', () => {
  it.each(LISTS)('is over the list and in the capsule, once as a heading (%s)', async (_, path) => {
    app = await openApp(path)
    await settle(() => heading() !== null && capsule() !== null, 'the name')
    expect(heading()!.textContent).not.toBe('')
    expect(capsule()!.textContent).toBe(heading()!.textContent)
    expect(document.querySelectorAll('h1')).toHaveLength(1)
    expect(centered()).toBe(false)
  })

  it('leaves home with its name in the middle of the bar, and nothing over the page', async () => {
    app = await openApp((fx) => `${base(fx)}/`)
    await settle(() => document.querySelector('header h1') !== null, 'the name')
    expect(centered()).toBe(true)
    expect(heading()).toBeNull()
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
