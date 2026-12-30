// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { DateGrid } from './date-grid'
import { act } from 'react'
import { installDomShims, mount, type FxMounted } from '@/testing/harness'

let m: FxMounted | undefined
beforeAll(installDomShims)
afterEach(async () => {
  await m?.unmount()
  m = undefined
})
function Host() {
  const [day, setDay] = useState('2027-01-31')
  return (
    <DateGrid
      value={day}
      onChange={setDay}
      min="2026-12-30"
      today="2026-12-30"
      label="Date"
      prev="Previous"
      next="Next"
    />
  )
}
const chosen = () => document.querySelector('[data-day][aria-pressed="true"]')?.getAttribute('data-day')
const key = async (k: string) => {
  const at = document.querySelector('[data-day][tabindex="0"]')!
  await act(async () => at.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })))
}

describe('the month a day is chosen from', () => {
  it('is always six weeks, with one stop for Tab', async () => {
    m = await mount(<Host />, { fixtures: true })
    expect(document.querySelectorAll('[data-day]')).toHaveLength(42)
    expect(document.querySelectorAll('[data-day][tabindex="0"]')).toHaveLength(1)
    await key('PageDown')
    expect(document.querySelectorAll('[data-day]')).toHaveLength(42)
  })
  it('goes by the keys, to the last day of a shorter month, and not before the first day allowed', async () => {
    m = await mount(<Host />, { fixtures: true })
    await key('PageDown')
    expect(chosen()).toBe('2027-02-28')
    expect(document.activeElement?.getAttribute('data-day')).toBe('2027-02-28')
    await key('ArrowUp')
    expect(chosen()).toBe('2027-02-21')
    await key('PageUp')
    await key('PageUp')
    expect(chosen()).toBe('2026-12-30')
  })
})
