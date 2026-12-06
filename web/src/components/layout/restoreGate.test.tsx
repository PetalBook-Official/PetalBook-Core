// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { sharedSpace, type FixtureData } from '@/api/fixtures/data/model'
import { SpaceGate } from '@/components/layout/SpaceGate'
import { SpaceSwitcher } from '@/components/layout/SpaceSwitcher'
import { startRestore } from '@/api/fixtures/data/archive'
import { clearRestoring } from '@/lib/restoring'
import { ts } from '@/i18n/storage'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'

// A member opens a space that is archived (docs/api.md, "Archive"): the space is in the list from its row, opening it
// answers 503 restoring with the seconds it needs, and the screen waits for it and then opens the space.

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  clearRestoring('default')
})

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const text = () => document.body.textContent ?? ''
const archivedRow = (d: FixtureData) => {
  d.spaces[0].info.storage = { cache: 'archived', assets: 'space', remote: null, archivedAt: '2026-10-02T08:00:00Z' }
}

describe('opening a space that is archived', () => {
  const routes = (
    <SidebarProvider>
      <Routes>
        <Route path="/s/:space" element={<SpaceGate />}>
          <Route index element={<div>the pages of the space</div>} />
        </Route>
      </Routes>
    </SidebarProvider>
  )

  it('shows the seconds the server says, asks again after Retry-After, and opens the space when it answers', async () => {
    // The mock restores a space two seconds after it was asked, and says so (data/archive.ts) until then.
    m = await mount(routes, {
      entries: ['/s/default'],
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          archivedRow(d)
          d.admin.spaceExtra.default = { storage: { cache: 'archived', archivedAt: '2026-10-02T08:00:00Z' } as never }
          startRestore(d, 'default', Date.now(), 2)
        },
      },
    })
    await settle(() => text().includes(ts.restoring.eta(2)) || text().includes(ts.restoring.eta(1)), 'the wait')
    expect(text()).not.toContain('the pages of the space')
    await settle(() => text().includes('the pages of the space'), 'the space', 8_000)
    expect(m.requests.filter((r) => r.url.startsWith('/api/spaces/default/pages')).length).toBeGreaterThanOrEqual(2)
  })

  it('answers a request inside an open space that says restoring with the same screen', async () => {
    m = await mount(routes, { entries: ['/s/default'], signIn: true, fixtures: { mode: 'accounts' } })
    await settle(() => text().includes('the pages of the space'), 'the space')
    m.fx.fail(
      'GET',
      '/api/spaces/default/pages',
      503,
      { code: 'restoring', message: 'restoring', phase: 'fetching', eta: 30 },
      { times: 1, headers: { 'Retry-After': '1' } },
    )
    // Any request of the space that says restoring takes the screen over; the first of them is the screen's own.
    await m.qc.getQueryCache().clear()
    const { spaceApi } = await import('@/api/client')
    await spaceApi('default')
      .listPages({ limit: 1 })
      .catch(() => undefined)
    await settle(() => text().includes(ts.restoring.title), 'the screen')
    await settle(() => text().includes('the pages of the space'), 'the space again', 8_000)
  })
})

describe('the list of spaces', () => {
  it('shows an archived space with a small mark, and a restoring one too', async () => {
    m = await mount(
      <SidebarProvider>
        <Routes>
          <Route path="/s/:space" element={<SpaceSwitcher />} />
        </Routes>
      </SidebarProvider>,
      {
        entries: ['/s/default'],
        signIn: true,
        fixtures: {
          mode: 'accounts',
          data: (d) => {
            sharedSpace(d, 'owner', '旧资料')
            d.spaces[1].info.storage = {
              cache: 'restoring',
              assets: 'space',
              remote: null,
              restore: { phase: 'fetching', eta: 9 },
            }
            archivedRow(d)
          },
        },
      },
    )
    await settle(() => document.querySelector('[aria-haspopup="menu"]') !== null, 'the switcher')
    await click(document.querySelector('[aria-haspopup="menu"]'))
    await settle(() => document.querySelectorAll('[role="menuitemradio"]').length >= 2, 'the spaces')
    const items = [...document.querySelectorAll('[role="menuitemradio"]')]
    expect(items.filter((e) => e.textContent!.includes(ts.restoring.archivedHint))).toHaveLength(2)
    // A finger needs room on a server's switcher too, not only on a local engine's: every row, the spaces and the actions.
    const rows = [...document.querySelectorAll('[role="menuitemradio"], [role="menuitem"]')]
    expect(rows.length).toBeGreaterThan(items.length)
    for (const r of rows) {
      expect(r.className).toContain('pointer-coarse:min-h-11')
      expect(r.className).toContain('max-md:min-h-11')
    }
  })
})
