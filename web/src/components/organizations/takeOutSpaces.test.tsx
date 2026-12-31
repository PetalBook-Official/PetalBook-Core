// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { foreignSpace } from '@/api/fixtures/data/scenes'
import { tps } from '@/i18n/pageSharing'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { TakeOutDialog } from './TakeOutDialog'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const ORG = '01TNSHARE1'

describe('leaving an organization', () => {
  it('lists a whole space opened by its link as such', async () => {
    m = await mount(<TakeOutDialog tenant={ORG} tenantName="Acme" user={null} name="admin" onClose={() => {}} />, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        const d = fx.data
        const me = d.auth.users.find((u) => u.username === MOCK_ADMIN.username)!.id
        d.admin.tenants.push({ ...d.admin.tenants[0], id: ORG, slug: 'acme', name: 'Acme', default: false })
        d.admin.members[ORG] = [
          {
            userId: me,
            role: 'member',
            via: 'created',
            state: 'active',
            emergency: false,
            joined: '2026-11-01T00:00:00Z',
          },
        ]
        const s = foreignSpace(fx, '手册')
        s.tenant = ORG
        s.access = 'linkRead'
        const link = { id: '01FSPLINK1', key: 'k3yk3yk3yk3yk3yk3yk3y_', ends: null }
        s.sharing = { link, openers: [{ user: me, at: Date.now(), link: link.id, blocked: false }] }
        return ['/']
      },
    })
    const list = () => document.querySelector('[data-slot="plan-opened"]')
    await settle(() => list() !== null, 'the list')
    expect(list()!.querySelector('h4')!.textContent).toBe(tps.openedByLink.title(true, 1))
    expect(list()!.querySelector('li')!.textContent).toBe(`${tps.openedByLink.space} · 手册`)
  })
})
