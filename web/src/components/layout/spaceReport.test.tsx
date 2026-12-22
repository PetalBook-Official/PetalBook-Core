// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { shareSpace } from '@/api/fixtures/data/scenes'
import { SpaceSwitcher } from '@/components/layout/SpaceSwitcher'
import { SidebarProvider } from '@/components/ui/sidebar'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { tmo } from '@/i18n/moderation'

// "Report space…" in the space menu: for a shared space, never for one's own personal space.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

async function open(shared: boolean) {
  m = await mount(
    <SidebarProvider>
      <Routes>
        <Route path="/s/:space" element={<SpaceSwitcher />} />
      </Routes>
    </SidebarProvider>,
    {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => [`/s/${shared ? shareSpace(fx, 'viewer').space : 'default'}`],
    },
  )
  const trigger = () => document.querySelector<HTMLElement>('[aria-haspopup="menu"]')
  await settle(() => trigger() !== null, 'the switcher')
  await click(trigger())
  await settle(() => document.querySelectorAll('[role^="menuitem"]').length > 0, 'the menu')
}
const item = () =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (e) => e.textContent?.trim() === tmo.report.space,
  )

describe('reporting a space from the space menu', () => {
  it('opens the dialog for a shared space', async () => {
    await open(true)
    await settle(() => item() !== undefined, 'the item')
    await click(item())
    await settle(() => document.querySelector('[data-slot="report-dialog"]') !== null, 'the dialog')
    expect(document.body.textContent).toContain(tmo.report.title.space)
  })

  it('is not offered for a personal space', async () => {
    await open(false)
    expect(item()).toBeUndefined()
  })
})
