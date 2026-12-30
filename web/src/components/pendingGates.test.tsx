// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { githubApp, githubInstallations, githubProvider } from '@/api/fixtures/data/connections'
import type { FixtureData } from '@/api/fixtures/data/model'
import { AdminGate } from '@/components/admin/AdminGate'
import { TenantProvider } from '@/components/layout/TenantProvider'
import { UserMenu } from '@/components/layout/UserMenu'
import SettingsRoute from '@/components/settings/SettingsRoute'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { tsec } from '@/i18n/security'
import { tfb } from '@/i18n/feedback'
import { tg } from '@/i18n/github'
import { addPerson, asTenantAdmin } from '@/testing/adminScene'
import { click, installDomShims, locationText, mount, settle, type FxMounted, openSubmenu } from '@/testing/harness'

// What an administrator may have switched off is not shown while the answer is still on its way, and then taken away:
// it waits, and is shown only once known to be on.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

function held() {
  let release: () => void = () => undefined
  const gate = new Promise<void>((resolve) => (release = resolve))
  return { gate, release }
}
// Every state of the page's text from now on, whatever moment it was in.
function watch(read: () => string) {
  const seen: string[] = []
  const note = () => seen.push(read())
  const observer = new MutationObserver(note)
  observer.observe(document.body, { subtree: true, childList: true, characterData: true })
  note()
  return { seen, stop: () => observer.disconnect() }
}
const idle = () => act(async () => void (await new Promise((r) => setTimeout(r, 50))))
const features = (url: string) => url.startsWith('/api/settings')

describe('the administration', () => {
  const routes = (
    <SidebarProvider>
      <Routes>
        <Route path="/admin/*" element={<AdminGate />} />
        <Route path="*" element={<div>elsewhere</div>} />
      </Routes>
    </SidebarProvider>
  )
  const links = () =>
    [...document.querySelectorAll(`nav[aria-label="${tc.nav}"] a`)].map((a) => a.textContent?.trim() ?? '')
  const tenantAdmin = (d: FixtureData) => {
    addPerson(d, 'second', { role: 'admin', siteAdmin: true })
    asTenantAdmin(d)
  }
  async function open(path: string, scene: (d: FixtureData) => void) {
    const h = held()
    m = await mount(routes, {
      entries: [path],
      signIn: true,
      fixtures: { mode: 'accounts', data: scene },
      delay: (_method, url) => (features(url) ? h.gate : 0),
    })
    return h
  }

  it('does not list the audit log while the organization’s features are asked, and never when it is off', async () => {
    const h = await open('/admin/groups', (d) => {
      tenantAdmin(d)
      d.features['features.tenantAudit'] = false
    })
    await settle(() => links().length > 0, 'the sidebar')
    expect(links()).not.toContain(tc.sections.audit)
    const w = watch(() => links().join('|'))
    h.release()
    await settle(() => m!.requests.some((r) => features(r.url)), 'the features asked')
    await idle()
    w.stop()
    expect(w.seen.some((s) => s.includes(tc.sections.audit))).toBe(false)
  })

  it('lists it once known to be on, and an address of it waits instead of being sent away', async () => {
    const h = await open('/admin/audit', (d) => {
      tenantAdmin(d)
      d.features['features.tenantAudit'] = true
    })
    await settle(
      () => document.querySelector('[data-slot="admin-layout"]') !== null || locationText() !== '',
      'the page',
    )
    await idle()
    expect(locationText()).toBe('/admin/audit')
    expect(links()).not.toContain(tc.sections.audit)
    h.release()
    await settle(() => links().includes(tc.sections.audit), 'the audit section')
    expect(locationText()).toBe('/admin/audit')
  })

  it('shows no download of the audit log until it is known to be on', async () => {
    const h = await open('/admin/audit', (d) => {
      d.features['features.auditDownload'] = false
    })
    await settle(() => document.querySelector('[data-chip="kind"]') !== null, 'the audit log')
    const w = watch(() => document.body.textContent ?? '')
    expect(document.querySelector(`a[aria-label="${tsec.audit.download}"]`)).toBeNull()
    h.release()
    await settle(() => m!.requests.some((r) => features(r.url)), 'the features asked')
    await idle()
    w.stop()
    expect(document.querySelector(`a[aria-label="${tsec.audit.download}"]`)).toBeNull()
    expect(w.seen.some((s) => s.includes(tsec.audit.downloadNote))).toBe(false)
  })
})

describe('the account menu', () => {
  const shell = (
    <TenantProvider>
      <UserMenu />
      <Routes>
        <Route path="*" element={<div>page</div>} />
      </Routes>
    </TenantProvider>
  )
  const items = () => [...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent?.trim())

  it('does not offer sending feedback until known, and never when it is off', async () => {
    const h = held()
    m = await mount(shell, {
      entries: ['/s/default/recent'],
      signIn: true,
      fixtures: { mode: 'accounts', empty: true, data: (d) => void (d.features['features.feedback'] = false) },
      delay: (_method, url) => (features(url) ? h.gate : 0),
    })
    await settle(() => document.querySelector('[aria-haspopup="menu"]') !== null, 'the menu')
    await click(document.querySelector('[aria-haspopup="menu"]'))
    await settle(() => items().length > 0, 'the items')
    await openSubmenu(document.querySelector('[data-slot="dropdown-menu-sub-trigger"]'))
    expect(items()).not.toContain(tfb.menu)
    const w = watch(() => items().join('|'))
    h.release()
    await settle(() => m!.requests.some((r) => features(r.url)), 'the features asked')
    await idle()
    w.stop()
    expect(w.seen.some((s) => s.includes(tfb.menu))).toBe(false)
  })
})

describe('the GitHub installations', () => {
  it('offers no install while it is not known whether GitHub connections are on', async () => {
    const h = held()
    m = await mount(
      <Routes>
        <Route path="/settings/:section?" element={<SettingsRoute />} />
      </Routes>,
      {
        signIn: true,
        fixtures: {
          mode: 'accounts',
          data: (d) => {
            githubProvider(d, 'connected')
            githubApp(d)
            githubInstallations(d)
            d.features['features.githubConnect'] = false
          },
        },
        entries: ['/settings/connections'],
        delay: (_method, url) => (features(url) ? h.gate : 0),
      },
    )
    const text = () => document.body.textContent ?? ''
    const installButton = () =>
      [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === tg.installs.install)
    await settle(() => document.querySelector('[data-installation="5101"]') !== null, 'their installation')
    expect(installButton()).toBeUndefined()
    const w = watch(() => (installButton() ? 'install' : ''))
    h.release()
    await settle(() => text().includes(tg.installs.off), 'the note')
    w.stop()
    expect(w.seen.includes('install')).toBe(false)
  })
})
