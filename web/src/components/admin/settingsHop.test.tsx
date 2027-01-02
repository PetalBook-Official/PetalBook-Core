// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useNavigate, type RouteObject } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { AppPages } from '@/components/layout/AppPages'
import { useOpenSettings } from '@/components/settings/useSettings'
import { click, installDomShims, locationText, mount, settle, type, type FxMounted } from '@/testing/harness'
import { openLine, revealSetting, customValue } from '@/testing/settingsPage'
import { question } from '@/testing/question'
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

const failures = () =>
  document.querySelector<HTMLInputElement>('[data-key="signin.maxFailures"] input:not([type="checkbox"])')

describe('the guard of an administration settings page', () => {
  it('does not ask on opening or closing personal settings, and keeps the typed value', async () => {
    m = await mount(null, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: ['/admin/security/settings'],
      routes: [{ path: '*', element: <AppPages routes={pages} dialog={<Dialog />} /> }],
    })
    await revealSetting('signin.maxFailures')
    await openLine('site:signin.maxFailures')
    await customValue(document.querySelector('[data-key="signin.maxFailures"]'))
    await type(failures()!, '12')
    await click(document.querySelector('[data-testid="open"]'))
    await settle(() => document.querySelector('[data-testid="close"]') !== null, 'the dialog')
    expect(locationText()).toBe('/settings/preferences')
    await click(document.querySelector('[data-testid="close"]'))
    await settle(() => locationText() === '/admin/security/settings', 'closed')
    expect(question()).toBeNull()
    expect(failures()!.value).toBe('12')
  })
})
