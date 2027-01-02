// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { tt } from '@/i18n/tenants'
import { click, installDomShims, locationText, mount, settle, type, type FxMounted } from '@/testing/harness'
import { answer } from '@/testing/question'
import { saveBar, openLine, revealSetting, customValue } from '@/testing/settingsPage'
import { AdminGate } from './AdminGate'
// The tab this goes to is loaded lazily, and the old tab stays on screen until it is. Loaded here first, so the test
// sees the tab arrive whether or not the run is busy.
import './AccessPanel'

// A page of settings inside the tabs of a section: going to another tab of the section is going elsewhere in the app, so
// it asks while something is changed (the tabs are links of the router).

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  vi.restoreAllMocks()
  await m?.unmount()
  m = undefined
})

const tab = (label: string) =>
  [...document.querySelectorAll<HTMLAnchorElement>(`nav[aria-label="${tc.tabsLabel}"] a`)].find(
    (a) => a.textContent === label,
  )!

const failures = () =>
  document.querySelector<HTMLInputElement>('[data-key="signin.maxFailures"] input:not([type="checkbox"])')

describe('changing the tab of a section', () => {
  it('asks first while the page has changes, stays when declined, goes when confirmed', async () => {
    m = await mount(null, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: ['/admin/security/settings'],
      routes: [
        {
          path: '/admin/*',
          element: (
            <SidebarProvider>
              <AdminGate />
            </SidebarProvider>
          ),
        },
      ],
    })
    await revealSetting('signin.maxFailures')
    await openLine('site:signin.maxFailures')
    await customValue(document.querySelector('[data-key="signin.maxFailures"]'))
    await type(failures()!, '12')
    await click(tab(tc.tabs.security.access))
    await answer({ title: tt.settings.leaveUnsaved.title(1) }, 'keep')
    expect(locationText()).toBe('/admin/security/settings')
    expect(saveBar()).not.toBeNull()
    expect(failures()!.value).toBe('12')
    expect(document.querySelector('[data-key="signin.maxFailures"]')).not.toBeNull()
    await click(tab(tc.tabs.security.access))
    await answer({ title: tt.settings.leaveUnsaved.title(1) }, 'discard')
    await settle(() => locationText() === '/admin/security/access', 'the other tab')
    // The address moves before the old tab's form is gone: wait for its section to leave. Not by its title: a word as
    // short as that (限制, "restrict") is on the access tab too.
    await settle(() => document.querySelector('[data-key="signin.maxFailures"]') === null, 'the old tab to go')
    expect(failures()).toBeNull()
    expect(saveBar()).toBeNull()
  })
})

describe('a hit of the search that leads away', () => {
  it('asks the same question while the page has changes', async () => {
    m = await mount(null, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: ['/admin/security/settings'],
      routes: [
        {
          path: '/admin/*',
          element: (
            <SidebarProvider>
              <AdminGate />
            </SidebarProvider>
          ),
        },
      ],
    })
    await revealSetting('signin.maxFailures')
    await openLine('site:signin.maxFailures')
    await customValue(document.querySelector('[data-key="signin.maxFailures"]'))
    await type(failures()!, '12')
    await type(document.querySelector<HTMLInputElement>('[data-slot="find-field"] input')!, tc.tabs.security.access)
    const hit = () => document.querySelector('[data-find="security/access"]')
    await settle(() => hit() !== null, 'the hit')
    await click(hit())
    await answer({ title: tt.settings.leaveUnsaved.title(1) }, 'keep')
    expect(locationText()).toBe('/admin/security/settings')
    expect(failures()!.value).toBe('12')
  })
})
