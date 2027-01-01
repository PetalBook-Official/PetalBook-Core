// @vitest-environment jsdom
// While lockout is off its length and what it stops are not on the page; asked for by a link or the search they are,
// greyed.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { AdminGate } from '../AdminGate'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

describe('a lockout setting asked for while lockout is off', () => {
  it.each(['signin.lockout.minutes', 'signin.lockout.scope'])('%s cannot be changed', async (key) => {
    m = await mount(
      <SidebarProvider>
        <Routes>
          <Route path="/admin/*" element={<AdminGate />} />
        </Routes>
      </SidebarProvider>,
      { signIn: true, fixtures: { mode: 'accounts' }, entries: [`/admin/security/settings?setting=${key}`] },
    )
    const controls = () => [
      ...document.querySelectorAll<HTMLButtonElement>(
        `[data-key="${key}"] :is(input, select, [role="radio"], [role="switch"])`,
      ),
    ]
    await settle(() => controls().length > 0, 'the line', 750)
    for (const c of controls()) expect(c.disabled || c.getAttribute('aria-disabled') === 'true', c.outerHTML).toBe(true)
  })
})
