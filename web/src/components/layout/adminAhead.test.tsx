// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { SidebarProvider } from '@/components/ui/sidebar'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { addPerson } from '@/testing/adminScene'
import type { FixtureData } from '@/api/fixtures/data/model'
import * as preload from '@/lib/preload'
import { t } from '@/i18n'
import { UserMenu } from './UserMenu'

// The code of the administration is read when the menu that holds its entry is opened, so that entering waits for
// nothing. Never for a person who has no administration, nor on a connection that saves data.

beforeAll(installDomShims)
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  Object.defineProperty(navigator, 'connection', { value: undefined, configurable: true })
})

const read = vi
  .spyOn(preload.chunks, 'admin')
  .mockImplementation(() => Promise.resolve({ default: () => null }) as never)
const trigger = () => document.querySelector<HTMLButtonElement>(`button[aria-label^="${t.userMenu.label}"]`)
const openMenu = async (scene?: (d: FixtureData) => void) => {
  m = await mount(
    <SidebarProvider>
      <UserMenu />
    </SidebarProvider>,
    { signIn: true, fixtures: { mode: 'accounts', data: (d) => void scene?.(d) } },
  )
  await settle(() => trigger() !== null, 'the menu')
  await click(trigger()!)
  await settle(() => document.querySelector('[role="menu"]') !== null, 'the menu open')
}

describe('opening the account menu', () => {
  it('reads nothing for someone without the administration', async () => {
    await openMenu((d) => {
      Object.assign(d.auth.users[0]!, { role: 'user', siteAdmin: false, permissions: [] })
      addPerson(d, 'boss', { role: 'admin', siteAdmin: true })
    })
    expect(document.body.textContent).not.toContain(t.userMenu.admin)
    expect(read).not.toHaveBeenCalled()
  })

  it('reads nothing on a connection that saves data', async () => {
    Object.defineProperty(navigator, 'connection', { value: { saveData: true }, configurable: true })
    await openMenu()
    expect(read).not.toHaveBeenCalled()
  })

  it('reads the code once', async () => {
    await openMenu()
    await settle(() => read.mock.calls.length > 0, 'the read')
    expect(read).toHaveBeenCalledTimes(1)
  })
})
