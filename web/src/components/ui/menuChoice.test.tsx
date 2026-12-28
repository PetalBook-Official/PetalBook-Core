// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { LanguageToggle } from '@/components/layout/LanguageMenu'
import { ThemeToggle } from '@/components/layout/ThemeToggle'
import { t } from '@/i18n'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'

// A choice of one in a menu is made with one press, and the menu closes (the shared DropdownMenuRadioItem).

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const choices = () => [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]

describe('choosing an entry closes the menu', () => {
  for (const [name, label, Toggle] of [
    ['theme', () => t.theme.toggle, ThemeToggle],
    ['language', () => t.language.label, LanguageToggle],
  ] as const)
    // The one that is checked already, and (for the theme, which reloads nothing) another one.
    it.each(name === 'theme' ? [true, false] : [true])(`${name}, the one in use: %s`, async (same) => {
      m = await mount(<Toggle />, { fixtures: true })
      await click(document.querySelector(`button[aria-label="${label()}"]`))
      await settle(() => choices().length > 1, 'the menu')
      await click(choices().find((c) => (c.getAttribute('aria-checked') === 'true') === same)!)
      await settle(() => choices().length === 0, 'the menu closed')
      expect(choices()).toHaveLength(0)
    })
})
