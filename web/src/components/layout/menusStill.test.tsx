// @vitest-environment jsdom
import { useSyncExternalStore } from 'react'
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SiteLink } from '@/api/types'
import { SidebarLinks } from '@/components/links/SidebarLinks'
import { tnav } from '@/i18n/nav'
import { to } from '@/i18n/onboard'
import { click, installDomShims, mount, settle, type FxMounted, openSubmenu } from '@/testing/harness'
import { t } from '@/i18n'
import { UserMenu } from './UserMenu'

// What a menu offers is what was known as it opened: an answer that comes later waits for the next opening, so no entry
// moves under the pointer (lib/known).

// What the server has answered so far.
const answers = vi.hoisted(() => {
  let now = { contact: '', more: '' }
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
const own = (id: string): SiteLink => ({
  id,
  kind: 'own',
  names: { 'zh-CN': id, 'en-US': id },
  icon: '',
  url: `https://${id}.example.com`,
  places: { sidebar: 'icon' },
})
const FEW = [own('a'), own('b'), own('c')]
const MORE = [...FEW, own('d')]
vi.mock('@/lib/features', async (original) => ({
  ...(await original<typeof import('@/lib/features')>()),
  useContact: () => useSyncExternalStore(answers.subscribe, () => answers.get().contact),
  useMenuLinks: () => useSyncExternalStore(answers.subscribe, () => (answers.get().more ? MORE : FEW)),
}))

beforeAll(installDomShims)
beforeEach(() => answers.set({ contact: '', more: '' }))

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const entries = () => [...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent)

describe('an entry that is learned of while the menu is open', () => {
  const run = async (Menu: () => React.ReactNode, trigger: () => string, late: object, open: () => Promise<void>) => {
    m = await mount(<Menu />, { fixtures: { mode: 'accounts' }, signIn: true })
    const button = () => document.querySelector<HTMLElement>(`button[aria-label^="${trigger()}"]`)
    await settle(() => button() !== null, 'the button')
    const show = async () => {
      await click(button())
      await settle(() => entries().length > 0, 'the menu')
      await open()
    }
    await show()
    const before = entries()
    await act(async () => answers.set(late))
    expect(entries()).toEqual(before)
    await click(button())
    await settle(() => entries().length === 0, 'closed')
    await show()
    expect(entries()).toHaveLength(before.length + 1)
  }

  it('the help of the account menu: waits for the next opening', () =>
    run(
      UserMenu,
      () => t.userMenu.label,
      { contact: 'help@example.com' },
      async () => {
        const n = entries().length
        await openSubmenu(
          [...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent === to.help.label),
        )
        await settle(() => entries().length > n, 'the submenu')
      },
    ))

  it('the sidebar`s "…": waits for the next opening', () =>
    run(
      SidebarLinks,
      () => tnav.moreLinks,
      { more: 'yes' },
      async () => undefined,
    ))
})
