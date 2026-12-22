// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { markSignedIn } from '@/api/client'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { addSpaces } from '@/api/fixtures/data/scenes'
import type { FixtureData } from '@/api/fixtures/data/model'
import { createFixtureServer } from '@/api/fixtures/server'
import { t } from '@/i18n'
import { click, installDomShims, settle, type } from '@/testing/harness'

// The page of all spaces: searchable, 50 at a time, a pin on each row.

beforeAll(installDomShims)

let host: HTMLElement | undefined
let root: Root | undefined
const realFetch = globalThis.fetch

beforeEach(() => localStorage.clear())
afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  host?.remove()
  document.body.innerHTML = ''
  globalThis.fetch = realFetch
  vi.unstubAllGlobals()
  markSignedIn()
  root = host = undefined
  vi.resetModules()
})

async function boot(scene: (d: FixtureData) => void) {
  const fx = createFixtureServer({ now: () => Date.now(), mode: 'single', local: true, data: scene })
  globalThis.fetch = fixtureFetch(fx)
  window.history.pushState({}, '', '/spaces')
  const { default: App } = await import('@/App')
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
  return fx
}

const rows = () => [...document.querySelectorAll<HTMLElement>('[data-slot="all-spaces-row"]')]
const names = () => rows().map((r) => r.querySelector('a > span:nth-child(2)')?.textContent ?? '')
const search = () => document.querySelector<HTMLInputElement>(`input[aria-label="${t.spaces.searchSpaces}"]`)
const pin = (name: string) =>
  document.querySelector<HTMLElement>(`button[aria-label$="“${name}”"], button[aria-label$="「${name}」"]`)
const more = () =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find(
    (b) => b.textContent?.startsWith('Show') || b.textContent?.startsWith('再显示'),
  )

describe('the page of all spaces', () => {
  it('lists 50 at a time and shows more on request', async () => {
    await boot((d) => addSpaces(d, 119))
    await settle(() => rows().length > 0, 'the list')
    expect(rows()).toHaveLength(50)
    expect(document.body.textContent).toContain(t.spaces.allSpacesSummary(120))
    await click(more())
    await settle(() => rows().length === 100, 'the second page')
    await click(more())
    await settle(() => rows().length === 120, 'the last page')
    expect(more()).toBeUndefined()
  })

  it('searches by name with case and accents ignored, and starts again from the first page', async () => {
    await boot((d) => {
      addSpaces(d, 60, { names: ['Café notes'] })
    })
    await settle(() => rows().length === 50, 'the list')
    await type(search()!, 'CAFE')
    await settle(() => rows().length === 1, 'the match')
    expect(names()).toEqual(['Café notes'])
    await type(search()!, 'nothing like it')
    await settle(() => rows().length === 0, 'no match')
    expect(document.body.textContent).toContain(t.spaces.noMatchSpaces)
  })

  it('pins and unpins from a row, and the pin limit is told', async () => {
    const fx = await boot((d) => addSpaces(d, 25, { pinned: Array.from({ length: 19 }, (_, i) => i) }))
    await settle(() => rows().length > 0, 'the list')
    // 19 are pinned; the 20th is allowed, the 21st is not.
    await click(pin('Space 20'))
    await settle(() => fx.data.spaces.find((s) => s.info.name === 'Space 20')!.info.pinned === true, 'the pin')
    await settle(() => pin('Space 20')?.getAttribute('aria-label') === t.spaces.unpin('Space 20'), 'the unpin control')
    await click(pin('Space 21'))
    await settle(() => document.body.textContent?.includes(t.spaces.pinLimit(20)) === true, 'the limit told')
    expect(fx.data.spaces.find((s) => s.info.name === 'Space 21')!.info.pinned).toBe(false)
    await click(pin('Space 20'))
    await settle(() => fx.data.spaces.find((s) => s.info.name === 'Space 20')!.info.pinned === false, 'the unpin')
  })

  it('has an icon before every name, also of a space that was given none', async () => {
    await boot((d) => {
      addSpaces(d, 3)
      d.spaces[1].info.icon = { emoji: '🌿' }
    })
    await settle(() => rows().length > 0, 'the list')
    for (const r of rows()) expect(r.querySelector('a > span:first-child')!.childElementCount).toBe(1)
  })

  it('has a link to each space', async () => {
    await boot((d) => addSpaces(d, 3))
    await settle(() => rows().length > 0, 'the list')
    expect(rows()[1].querySelector('a')?.getAttribute('href')).toBe('/s/01FMANY001/')
  })
})
