// @vitest-environment jsdom
import { useSyncExternalStore } from 'react'
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SiteLink } from '@/api/types'
import { HelpMenu } from '@/components/onboarding/HelpMenu'
import { to } from '@/i18n/onboard'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { t } from '@/i18n'
import { UserMenu } from './UserMenu'

// What a menu offers is what was known as it opened: an answer that comes later waits for the next opening, so no entry
// moves under the pointer (lib/known).

// What the server has answered so far.
const answers = vi.hoisted(() => {
  let now = { contact: '', help: '' }
  const listeners = new Set<() => void>()
  return {
    get: () => now,
    set: (next: Partial<typeof now>) => {
      now = { ...now, ...next }
      listeners.forEach((l) => l())
    },
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
  }
})
const NONE: SiteLink[] = []
const HELP: SiteLink[] = [
  {
    id: 'help',
    kind: 'help',
    names: { 'zh-CN': '', 'en-US': '' },
    icon: '',
    url: 'https://help.example.com',
    places: { help: 'label' },
  },
]
vi.mock('@/lib/features', async (original) => ({
  ...(await original<typeof import('@/lib/features')>()),
  useContact: () => useSyncExternalStore(answers.subscribe, () => answers.get().contact),
  useMenuLinks: () => useSyncExternalStore(answers.subscribe, () => (answers.get().help ? HELP : NONE)),
}))

beforeAll(installDomShims)
beforeEach(() => answers.set({ contact: '', help: '' }))

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const entries = () => [...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent)

describe('an entry that is learned of while the menu is open', () => {
  for (const [name, Menu, trigger, late, answer] of [
    ['the account menu', UserMenu, () => t.userMenu.label, 'contact', 'help@example.com'],
    ['the help menu', HelpMenu, () => to.help.label, 'help', 'https://help.example.com'],
  ] as const)
    it(`${name}: waits for the next opening`, async () => {
      m = await mount(<Menu />, { fixtures: { mode: 'accounts' }, signIn: true })
      const button = () => document.querySelector<HTMLElement>(`button[aria-label^="${trigger()}"]`)
      await settle(() => button() !== null, 'the button')
      await click(button())
      await settle(() => entries().length > 0, 'the menu')
      const before = entries()
      await act(async () => answers.set({ [late]: answer }))
      expect(entries()).toEqual(before)
      await click(button())
      await settle(() => entries().length === 0, 'closed')
      await click(button())
      await settle(() => entries().length > 0, 'opened again')
      expect(entries()).toHaveLength(before.length + 1)
    })
})
