// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FilterChip } from '@/components/ui/filter-chip'
import { tc } from '@/i18n/console'
import { click, installDomShims, mount, settle, type Mounted } from '@/testing/harness'

let m: Mounted | undefined
beforeEach(() => {
  installDomShims()
})
afterEach(async () => {
  vi.restoreAllMocks()
  await m?.unmount()
  m = undefined
})

const LONG = 'Automatic cleanup of attachments changed for a space'
const chip = () => document.querySelector<HTMLElement>('[data-chip="kind"]')!
const tip = () => document.querySelector('[data-slot="tooltip-content"]')
const wait = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)))

// The text is `full` px wide in a box of 100.
async function show(full: number) {
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(full)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100)
  m = await mount(
    <FilterChip
      name="kind"
      label="Action"
      allLabel="All"
      value="a"
      options={[{ value: 'a', label: LONG }]}
      onChange={() => {}}
    />,
    { fixtures: true },
  )
}

const send = (type: string, init: PointerEventInit = {}) =>
  act(async () => {
    chip()
      .querySelector('button')!
      .dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'touch', ...init }))
  })

describe('a chip whose text is cut short', () => {
  it('says it in full when it is held, and does not open its menu for that', async () => {
    await show(300)
    await send('pointerdown')
    await settle(() => tip() !== null, 'the full text')
    expect(tip()!.textContent).toContain(tc.chips.set('Action', LONG))
    await send('pointerup')
    await act(async () => {
      chip()
        .querySelector('button')!
        .dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    })
    await send('click')
    await wait(50)
    expect(document.querySelector('[role="menu"]')).toBeNull()
    // The next tap opens the menu as always.
    await click(chip().querySelector('button'))
    await settle(() => document.querySelector('[role="menu"]') !== null, 'the menu')
  })

  it('is not held while the strip is scrolled', async () => {
    await show(300)
    await send('pointerdown')
    await send('pointercancel')
    await wait(700)
    expect(tip()).toBeNull()
  })

  it('has nothing to add when it all fits', async () => {
    await show(100)
    await send('pointerdown')
    await wait(700)
    expect(tip()).toBeNull()
  })
})
