// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { t } from '@/i18n'
import { click, installDomShims, mount, type FxMounted } from '@/testing/harness'
import { ModeControl } from './ModeControl'

beforeAll(installDomShims)

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

describe('the appearance switch', () => {
  it('is the shared control, each choice with its icon', async () => {
    m = await mount(<ModeControl />, { fixtures: true })
    const group = document.querySelector(`[role="radiogroup"][aria-label="${t.prefs.mode}"]`)!
    expect(group.getAttribute('data-slot')).toBe('segmented')
    expect(group.querySelector('[data-slot="segmented-indicator"]')).not.toBeNull()
    const radios = [...group.querySelectorAll<HTMLElement>('[role="radio"]')]
    expect(radios.map((r) => r.textContent)).toEqual([t.theme.light, t.theme.dark, t.theme.system])
    expect(radios.every((r) => r.querySelector('svg[aria-hidden="true"]'))).toBe(true)
    await click(radios[1])
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    await click(radios[0])
    expect(document.documentElement.classList.contains('dark')).toBe(false)
  })
})
