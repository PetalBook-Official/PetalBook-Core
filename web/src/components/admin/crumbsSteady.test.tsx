// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { HOME_TENANT } from '@/lib/currentTenant'
import { adminPath } from '@/lib/urls'
import { addTenant, tenancyOn } from '@/testing/adminScene'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { AdminGate } from './AdminGate'
import { navFor } from './adminNav'

// The trail along the top of the console does not shift while the list of places (GET /api/admin/scopes) is read: a
// site administrator always has the whole site and the default organisation, so the trail is decided from the session.
// Where a place's name is not known yet, its crumb is a placeholder of its own, never a crumb inserted later.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
  </SidebarProvider>
)

// A crumb as the trail shows it: its text, or "…" for the placeholder of a name not read yet.
const trail = () =>
  [...document.querySelectorAll('[data-slot="admin-topbar"] [data-crumb]')].map((c) =>
    c.querySelector('[data-slot="crumb-skeleton"]') ? '…' : (c.textContent ?? ''),
  )

// Every trail drawn from the first one, while the scopes wait, until they are read and the page settles.
async function trailsOf(path: string, scene?: (d: FixtureData) => void) {
  let release = () => {}
  const gate = new Promise<void>((r) => (release = r))
  const seen: string[][] = []
  const watch = new MutationObserver(() => {
    const now = trail()
    if (now.length > 0 && JSON.stringify(now) !== JSON.stringify(seen.at(-1))) seen.push(now)
  })
  watch.observe(document.body, { subtree: true, childList: true, characterData: true })
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        tenancyOn(d)
        addTenant(d, 'acme', 'Acme')
        scene?.(d)
      },
    },
    entries: [path],
    delay: (_method, url) => (url.startsWith('/api/admin/scopes') ? gate : 0),
  })
  // A page may wait for the list before it draws its frame (an organisation's scope does, for the bar): then its first
  // trail is drawn with the list.
  await new Promise((r) => setTimeout(r, 300))
  release()
  await settle(() => trail().length > 0, `the trail of ${path}`)
  if (seen.length === 0) seen.push(trail())
  await settle(() => m!.requests.some((r) => r.url.startsWith('/api/admin/scopes')), 'the scopes asked')
  await new Promise((r) => setTimeout(r, 150))
  watch.disconnect()
  const last = trail()
  await m.unmount()
  m = undefined
  return { seen, last }
}

const pages = (site: boolean, org: boolean, scope: string | null) =>
  navFor(site, org).flatMap((s) =>
    s.key === 'home' ? [adminPath(undefined, undefined, scope)] : s.tabs.map((t) => adminPath(s.key, t.key, scope)),
  )

describe('the trail while the list of places is read', () => {
  it('is the same from its first drawing on every page of the whole site', async () => {
    for (const path of pages(true, false, null)) {
      const { seen, last } = await trailsOf(path)
      expect(seen[0], path).toEqual(last)
      expect(seen.length, `${path}: ${JSON.stringify(seen)}`).toBe(1)
      expect(last[0], path).toBe('全站')
    }
  }, 300_000)

  it("only fills in a placeholder in an organisation's scope, never adds a crumb", async () => {
    for (const scope of ['01TNACMEXX', HOME_TENANT])
      for (const path of pages(true, scope !== HOME_TENANT, scope)) {
        const { seen, last } = await trailsOf(path)
        for (const s of seen) {
          expect(s.length, `${path}: ${JSON.stringify(seen)}`).toBe(last.length)
          s.forEach((c, i) => expect(c === '…' || c === last[i], `${path}: ${JSON.stringify(seen)}`).toBe(true))
        }
        expect(last[0], path).not.toBe('…')
      }
  }, 300_000)
})
