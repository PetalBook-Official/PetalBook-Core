// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { giveSpaceIcon } from '@/api/fixtures/data/avatars'
import { keys } from '@/api/hooks'
import type { SpaceInfo } from '@/api/types'
import { apiErrorText } from '@/i18n/apiErrors'
import { t } from '@/i18n'
import { tp } from '@/i18n/people'
import { openLines, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// The icon section of a space's settings: an emoji or an icon from the picker, an image checked before it goes, back
// to none; the list takes the new icon at once; without the manage permission it is only shown.

beforeAll(() => {
  installDomShims()
  URL.createObjectURL = () => 'blob:preview'
  URL.revokeObjectURL = () => undefined
})
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const routes = (
  <Routes>
    <Route path="/settings/:section?" element={<SettingsRoute />} />
  </Routes>
)
const w = tp.spaceIcon
const section = () => document.querySelector<HTMLElement>('section[aria-labelledby="space-icon-title"]')
const button = (label: string) =>
  [...(section()?.querySelectorAll<HTMLElement>('button') ?? [])].find((b) => b.textContent?.includes(label))
// (The "?" of the heading is not one of the section's actions.)
const actions = () => [
  ...(section()?.querySelectorAll('button:not([data-slot="help-popover"], [data-spot-opens])') ?? []),
]
const labels = () => actions().map((b) => b.textContent?.trim() ?? '')
const puts = () => m!.requests.filter((r) => r.method === 'PUT' && /\/icon$/.test(r.url))
const spaceInList = () => m!.qc.getQueryData<{ spaces: SpaceInfo[] }>(keys.spaces)?.spaces[0]
// The settings are a dialog too: the picker is the last one.
const picker = () => [...document.querySelectorAll('[role="dialog"]')].at(-1)!
const saveIcon = () => click([...picker().querySelectorAll('button')].find((b) => b.textContent === t.icons.save))
const state = () => section()?.querySelector('[data-slot="space-icon-state"]')?.textContent ?? ''

async function open(scene: (d: FixtureData) => void = () => undefined) {
  m = await mount(routes, {
    entries: ['/settings/general'],
    signIn: true,
    fixtures: { mode: 'accounts', data: scene },
  })
  await settle(() => section() !== null, 'the icon section')
  await openLines(section()!)
}
async function choose(file: File) {
  const input = section()!.querySelector<HTMLInputElement>('input[type="file"]')!
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })))
}
const png = (size = 100, name = 'i.png', type = 'image/png') => new File([new Uint8Array(size)], name, { type })
const error = () => section()?.querySelector('[role="alert"]')?.textContent ?? ''

describe("a space's icon in its settings", () => {
  it('starts with none: it can be chosen or uploaded, and there is nothing to remove', async () => {
    await open()
    expect(state()).toContain(w.none)
    expect(labels()).toEqual([w.choose, w.pick])
    expect(section()!.querySelector('[data-slot="space-icon"]')).toBeNull()
  })

  it('takes an emoji from the picker, shows it, and the list has it at once', async () => {
    await open()
    await click(button(w.pick))
    await settle(() => document.querySelector(`input[aria-label="${t.icons.emoji}"]`) !== null, 'the picker')
    // No colors are offered for an emoji.
    expect(picker().querySelector('[role="radiogroup"]')).toBeNull()
    expect(picker().textContent).toContain(w.pickTitle)
    await type(document.querySelector<HTMLInputElement>(`input[aria-label="${t.icons.emoji}"]`)!, '🌸')
    await saveIcon()
    await settle(() => puts().length === 1, 'the request')
    expect(JSON.parse(puts()[0].body!)).toEqual({ emoji: '🌸' })
    await settle(() => state().includes(w.emojiNow), 'the section')
    expect(section()!.querySelector('[data-slot="space-icon"]')!.textContent).toBe('🌸')
    expect(spaceInList()!.icon).toEqual({ emoji: '🌸' })
    expect(labels()).toContain(w.remove)
  })

  it('takes a Lucide icon by its name', async () => {
    await open()
    await click(button(w.pick))
    await settle(() => document.querySelector('[role="option"][title="book-open"]') !== null, 'the icons')
    await click(document.querySelector('[role="option"][title="book-open"]'))
    await saveIcon()
    await settle(() => puts().length === 1, 'the request')
    expect(JSON.parse(puts()[0].body!)).toEqual({ icon: 'book-open' })
    await settle(() => state().includes(w.iconNow), 'the section')
    expect(section()!.querySelector('svg[data-icon="book-open"]')).not.toBeNull()
  })

  it('refuses a file over 1 MB and an SVG before sending anything', async () => {
    await open()
    await choose(png((1 << 20) + 1))
    expect(error()).toBe(apiErrorText('image_too_large', { limit: '1 MB' }))
    await choose(new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], 'x.svg', { type: 'image/svg+xml' }))
    expect(error()).toBe(apiErrorText('image_type', {}))
    expect(puts()).toHaveLength(0)
  })

  it('previews the crop in a rounded square, uploads it, and shows the address the server gave', async () => {
    await open()
    await choose(png())
    const preview = section()!.querySelector<HTMLElement>('[data-slot="image-preview"] img')!
    expect(preview.className).toContain('rounded-xl')
    await click(button(w.useThis))
    await settle(() => puts().length === 1, 'the upload')
    expect(puts()[0].url).toMatch(/^\/api\/spaces\/[^/]+\/icon$/)
    await settle(() => state().includes(w.imageNow), 'the section')
    expect(section()!.querySelector('img[data-slot="space-icon"]')!.getAttribute('src')).toMatch(
      /^\/api\/avatars\/spaces\/.+\?v=1$/,
    )
    expect(spaceInList()!.icon).toEqual({ url: expect.stringMatching(/^\/api\/avatars\/spaces\/.+\?v=1$/) })
    // Another image is another address.
    await choose(png(50, 'b.png'))
    await click(button(w.useThis))
    await settle(() => (spaceInList()!.icon as { url: string }).url.endsWith('v=2'), 'version 2')
  })

  it("shows the server's refusal in plain words and keeps the icon it had", async () => {
    await open((d) => giveSpaceIcon(d, d.spaces[0].info.id, { emoji: '📚' }))
    m!.fx.fail('PUT', `/api/spaces/${spaceInList()!.id}/icon`, 422, { code: 'image_invalid' })
    await choose(png())
    await click(button(w.useThis))
    await settle(() => error() !== '', 'the refusal')
    expect(error()).toBe(apiErrorText('image_invalid', {}))
    expect(spaceInList()!.icon).toEqual({ emoji: '📚' })
  })

  it('goes back to none with Remove', async () => {
    await open((d) => giveSpaceIcon(d, d.spaces[0].info.id, 'picture'))
    expect(state()).toContain(w.imageNow)
    await click(button(w.remove))
    await settle(() => state().includes(w.none), 'back to none')
    expect(spaceInList()!.icon).toBeNull()
    expect(m!.requests.some((r) => r.method === 'DELETE' && /\/icon$/.test(r.url))).toBe(true)
    expect(labels()).not.toContain(w.remove)
  })

  it('is only shown to someone who may not manage the space', async () => {
    await open((d) => {
      d.spaces[0].info.permissions = ['read', 'write']
      giveSpaceIcon(d, d.spaces[0].info.id, { emoji: '🔬' })
    })
    expect(section()!.textContent).toContain(w.readOnly)
    expect(actions()).toHaveLength(0)
    expect(section()!.querySelector('[data-slot="space-icon"]')!.textContent).toBe('🔬')
  })
})

describe("the color of a space's icon", () => {
  const swatches = () => [...picker().querySelectorAll<HTMLElement>('[data-slot="icon-colors"] [role="radio"]')]
  const chosen = () => swatches().filter((s) => s.getAttribute('aria-checked') === 'true')
  const openPicker = async () => {
    await click(button(w.pick) ?? button(w.pickChange))
    await settle(() => document.querySelector('[role="option"][title="book-open"]') !== null, 'the icons')
  }
  const key = (el: Element, k: string) =>
    act(async () => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })))

  it('offers the swatches only once a Lucide icon is chosen, not for an emoji', async () => {
    await open()
    await openPicker()
    expect(swatches()).toHaveLength(0)
    await click(document.querySelector('[role="option"][title="book-open"]'))
    expect(swatches()).toHaveLength(9)
    await type(document.querySelector<HTMLInputElement>(`input[aria-label="${t.icons.emoji}"]`)!, '🌸')
    expect(swatches()).toHaveLength(0)
  })

  it('names every swatch, marks the one chosen with a check and not by color alone, and sizes them for touch', async () => {
    await open((d) => giveSpaceIcon(d, d.spaces[0].info.id, { icon: 'book-open', color: 'blue' }))
    await openPicker()
    const all = swatches()
    expect(all.map((s) => s.getAttribute('aria-label'))).toEqual([
      t.icons.noColor,
      ...['red', 'orange', 'amber', 'green', 'teal', 'blue', 'purple', 'pink'].map((c) =>
        t.icons.pickColor(t.icons.colors[c as keyof typeof t.icons.colors]),
      ),
    ])
    expect(chosen()).toHaveLength(1)
    expect(chosen()[0].dataset.color).toBe('blue')
    expect(chosen()[0].querySelector('svg')).not.toBeNull()
    expect(all.filter((s) => s.querySelector('svg'))).toHaveLength(1)
    for (const s of all) {
      expect(s.className).toContain('size-8')
      expect(s.className).toContain('pointer-coarse:size-9')
      expect(s.className).toContain('touch-hit')
    }
    // Only the one chosen is in the tab order; the others are reached by the arrows.
    expect(all.filter((s) => s.tabIndex === 0)).toEqual(chosen())
  })

  it('moves with the arrow keys, wraps, and Home and End go to the ends', async () => {
    await open((d) => giveSpaceIcon(d, d.spaces[0].info.id, { icon: 'book-open' }))
    await openPicker()
    const group = picker().querySelector('[role="radiogroup"]')!
    expect(chosen()[0].dataset.color).toBe('default')
    await key(chosen()[0], 'ArrowRight')
    expect(chosen()[0].dataset.color).toBe('red')
    expect(document.activeElement).toBe(chosen()[0])
    await key(chosen()[0], 'End')
    expect(chosen()[0].dataset.color).toBe('pink')
    await key(chosen()[0], 'ArrowRight')
    expect(chosen()[0].dataset.color).toBe('default')
    await key(chosen()[0], 'ArrowLeft')
    expect(chosen()[0].dataset.color).toBe('pink')
    await key(chosen()[0], 'Home')
    expect(chosen()[0].dataset.color).toBe('default')
    expect(group.getAttribute('aria-label')).toBe(t.icons.color)
  })

  it('saves the icon with its color, shows it in that color, and the list has it at once', async () => {
    await open()
    await openPicker()
    await click(document.querySelector('[role="option"][title="book-open"]'))
    await click(swatches().find((s) => s.dataset.color === 'red'))
    await saveIcon()
    await settle(() => puts().length === 1, 'the request')
    expect(JSON.parse(puts()[0].body!)).toEqual({ icon: 'book-open', color: 'red' })
    await settle(() => state().includes(w.iconNow), 'the section')
    expect(section()!.querySelector<SVGElement>('svg[data-icon="book-open"]')!.style.color).toBe('var(--icon-red)')
    expect(spaceInList()!.icon).toEqual({ icon: 'book-open', color: 'red' })
    // The picker opens on the color it has; the default takes the color away.
    await openPicker()
    expect(chosen()[0].dataset.color).toBe('red')
    await click(swatches()[0])
    await saveIcon()
    await settle(() => puts().length === 2, 'the second request')
    expect(JSON.parse(puts()[1].body!)).toEqual({ icon: 'book-open' })
    await settle(() => spaceInList()!.icon !== null && !('color' in (spaceInList()!.icon as object)), 'no color')
  })

  it('sends an emoji without the color the icon had', async () => {
    await open((d) => giveSpaceIcon(d, d.spaces[0].info.id, { icon: 'book-open', color: 'green' }))
    await openPicker()
    await type(document.querySelector<HTMLInputElement>(`input[aria-label="${t.icons.emoji}"]`)!, '🌸')
    await saveIcon()
    await settle(() => puts().length === 1, 'the request')
    expect(JSON.parse(puts()[0].body!)).toEqual({ emoji: '🌸' })
  })

  it("shows the server's refusal of a color", async () => {
    await open()
    m!.fx.fail('PUT', `/api/spaces/${spaceInList()!.id}/icon`, 400, { code: 'invalid' })
    await openPicker()
    await click(document.querySelector('[role="option"][title="book-open"]'))
    await click(swatches().find((s) => s.dataset.color === 'red'))
    await saveIcon()
    await settle(() => picker().querySelector('[role="alert"]') !== null, 'the refusal')
    expect(spaceInList()!.icon ?? null).toBeNull()
  })

  it('is refused by the fixture server for a color that is none of the eight, as the real one does', async () => {
    await open()
    const id = spaceInList()!.id
    const r = await fetch(`/api/spaces/${id}/icon`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ icon: 'heart', color: 'chartreuse' }),
    })
    expect(r.status).toBe(400)
    expect(spaceInList()!.icon ?? null).toBeNull()
  })
})
