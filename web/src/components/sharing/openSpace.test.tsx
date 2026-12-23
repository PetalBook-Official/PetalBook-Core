// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished } from 'vitest'
import { Route, Routes } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { onSpaceAccess } from '@/api/client'
import { keys, notFoundRecheck, refreshSpaceAccess } from '@/api/hooks'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { openedSpace } from '@/api/fixtures/data/scenes'
import { SpaceGate } from '@/components/layout/SpaceGate'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tsh } from '@/i18n/sharing'
import { act, useContext, useEffect } from 'react'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { LostAccess } from './lostAccess'

// A space open to the organization, opened by its address: the notice and what it offers, and what stays of a page when
// the access goes.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const ORG = '01TNSHARE1'
let id = ''

function Inside() {
  const lost = useContext(LostAccess)
  return <p data-slot="inside">{lost ? 'lost' : 'here'}</p>
}

const notice = () => document.querySelector('[data-slot="open-space-notice"]')
const inside = () => document.querySelector('[data-slot="inside"]')?.textContent
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)

// What the app does when a request is refused (App.tsx).
function Refusals() {
  const qc = useQueryClient()
  useEffect(() => onSpaceAccess((space, notFound) => void refreshSpaceAccess(qc, space, notFound)), [qc])
  return null
}
const asked = (space: string) => m!.requests.filter((r) => r.method === 'GET' && r.url.endsWith(`/api/spaces/${space}`))
const pause = (ms: number) => act(async () => new Promise((r) => setTimeout(r, ms)))

async function open(path: (space: string) => string) {
  m = await mount(
    <SidebarProvider>
      <Refusals />
      <Routes>
        <Route path="/s/:space" element={<SpaceGate />}>
          <Route index element={<Inside />} />
          <Route path="p/:id" element={<Inside />} />
        </Route>
      </Routes>
    </SidebarProvider>,
    {
      signIn: true,
      // The answer for a space takes a moment, as over a network: a loop of asking is then counted, not spun.
      delay: (method, url) => (method === 'GET' && /\/api\/spaces\/[^/]+$/.test(url) ? 10 : 0),
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        const d = fx.data
        d.admin.tenants.push({ ...d.admin.tenants[0], id: ORG, slug: 'acme', name: 'Acme', default: false })
        const me = d.auth.users.find((u) => u.username === MOCK_ADMIN.username)!
        d.admin.members[ORG] = [
          {
            userId: me.id,
            role: 'member',
            via: 'created',
            state: 'active',
            emergency: false,
            joined: '2026-11-01T00:00:00Z',
          },
        ]
        d.auth.currentTenant = ORG
        id = openedSpace(fx, ORG).info.id
        return [path(id)]
      },
    },
  )
}

const close = async () => {
  m!.fx.data.admin.settings.find((s) => s.key === 'sharing.maxOpen')!.site.value = 'members'
  await m!.qc.invalidateQueries({ queryKey: keys.openedSpace(id) })
}

describe('a space open to the organization, opened by its address', () => {
  it('says the person is no member, and adds it to their list', async () => {
    await open((s) => `/s/${s}`)
    await settle(() => notice() !== null, 'the notice')
    expect(notice()!.textContent).toContain(tsh.notMember)
    expect(inside()).toBe('here')
    await click(button(tsh.add))
    await settle(() => button(tsh.remove) !== undefined, 'added')
    expect(inside()).toBe('here')
    await click(button(tsh.remove))
    await settle(() => button(tsh.add) !== undefined, 'taken out')
    expect(inside()).toBe('here')
  })

  it('keeps a page that is open when the access goes', async () => {
    await open((s) => `/s/${s}/p/01PAGE`)
    await settle(() => inside() === 'here', 'the page')
    await close()
    await settle(() => inside() === 'lost', 'the page, without access')
  })

  it('keeps nothing where no page was open', async () => {
    await open((s) => `/s/${s}`)
    await settle(() => inside() === 'here', 'the home')
    await close()
    // This person administers: what is left of the space for them is the administrator's way to it.
    await settle(() => inside() === undefined && notice() === null, 'nothing of the space')
  })
})

describe('the answer for a space that is not there', () => {
  it('is not asked for again and again when an open space closes long after it was read', async () => {
    const window = notFoundRecheck.ms
    notFoundRecheck.ms = 0
    onTestFinished(() => void (notFoundRecheck.ms = window))
    await open((s) => `/s/${s}/p/01PAGE`)
    await settle(() => inside() === 'here', 'the page')
    const before = asked(id).length
    await close()
    await settle(() => inside() === 'lost', 'the page, without access')
    await pause(300)
    expect(asked(id).length - before).toBeLessThanOrEqual(2)
  })

  it('is not asked for again and again at an address no space has', async () => {
    const window = notFoundRecheck.ms
    notFoundRecheck.ms = 100
    onTestFinished(() => void (notFoundRecheck.ms = window))
    await open(() => `/s/01NOSUCHSPACE`)
    await settle(() => m!.qc.getQueryData(keys.openedSpace('01NOSUCHSPACE')) === null, 'the answer')
    const before = asked('01NOSUCHSPACE').length
    // The window comes back to the front, after the time in which a second look waits.
    await pause(150)
    void m!.qc.invalidateQueries({ queryKey: keys.openedSpace('01NOSUCHSPACE') })
    await pause(600)
    expect(asked('01NOSUCHSPACE').length - before).toBeLessThanOrEqual(2)
  })
})
