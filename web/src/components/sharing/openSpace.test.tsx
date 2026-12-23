// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { useContext } from 'react'
import { Route, Routes } from 'react-router'
import { keys } from '@/api/hooks'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { openedSpace } from '@/api/fixtures/data/scenes'
import { SpaceGate } from '@/components/layout/SpaceGate'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tsh } from '@/i18n/sharing'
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

async function open(path: (space: string) => string) {
  m = await mount(
    <SidebarProvider>
      <Routes>
        <Route path="/s/:space" element={<SpaceGate />}>
          <Route index element={<Inside />} />
          <Route path="p/:id" element={<Inside />} />
        </Route>
      </Routes>
    </SidebarProvider>,
    {
      signIn: true,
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
