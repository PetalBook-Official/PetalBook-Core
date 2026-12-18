// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useNavigate, type RouteObject } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { AppPages } from '@/components/layout/AppPages'
import { useOpenSettings } from '@/components/settings/useSettings'
import { click, installDomShims, locationText, mount, settle, type, type FxMounted } from '@/testing/harness'
import { AdminGate } from './AdminGate'

// Personal settings open over an administration page and close back to it: the page is not left, so its guard for
// unsaved changes has nothing to ask.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  vi.restoreAllMocks()
  await m?.unmount()
  m = undefined
})

function Opener() {
  const open = useOpenSettings()
  return (
    <button type="button" data-testid="open" onClick={() => open('preferences')}>
      open
    </button>
  )
}
function Dialog() {
  const navigate = useNavigate()
  return (
    <button type="button" data-testid="close" onClick={() => navigate(-1)}>
      close
    </button>
  )
}
const pages: RouteObject[] = [
  {
    path: 'admin/*',
    element: (
      <SidebarProvider>
        <AdminGate />
        <Opener />
      </SidebarProvider>
    ),
  },
]

describe('the guard of an administration settings page', () => {
  it('does not ask on opening or closing personal settings, and keeps the typed value', async () => {
    m = await mount(null, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: ['/admin/security'],
      routes: [{ path: '*', element: <AppPages routes={pages} dialog={<Dialog />} /> }],
    })
    await settle(() => document.querySelector('#security-limit-maxFailures') !== null, 'the security form')
    await type(document.querySelector<HTMLInputElement>('#security-limit-maxFailures')!, '12')
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await click(document.querySelector('[data-testid="open"]'))
    await settle(() => document.querySelector('[data-testid="close"]') !== null, 'the dialog')
    expect(locationText()).toBe('/settings/preferences')
    await click(document.querySelector('[data-testid="close"]'))
    await settle(() => locationText() === '/admin/security', 'closed')
    expect(ask).not.toHaveBeenCalled()
    expect(document.querySelector<HTMLInputElement>('#security-limit-maxFailures')!.value).toBe('12')
  })
})
