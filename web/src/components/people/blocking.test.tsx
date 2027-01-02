// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { addPerson, blockPeople, inviteMe, inviteTo, shareSpace } from '@/api/fixtures/data/scenes'
import { sharedSpace } from '@/api/fixtures/data/model'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { pickFromMenu } from '@/testing/harness'
import { tbl } from '@/i18n/blocking'
import { SidebarProvider } from '@/components/ui/sidebar'
import NotificationsPage from '@/components/notifications/NotificationsPage'
import SettingsRoute from '@/components/settings/SettingsRoute'
import AllSpacesPage from '@/components/spaces/AllSpacesPage'

// Blocked people and the invitations to spaces, against the fixture server.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const text = () => document.body.textContent ?? ''
const button = (label: string, within: ParentNode = document) =>
  [...within.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
  )
const block = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]')!

async function openBlocked(n: number) {
  m = await mount(
    <Routes>
      <Route path="/settings/:section?" element={<SettingsRoute />} />
    </Routes>,
    {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        blockPeople(fx.data, n)
        return ['/settings/blocked']
      },
    },
  )
  await settle(
    () => document.querySelector('[data-slot="settings-dialog"] [data-slot="help-popover"]') !== null,
    'the section',
  )
}

describe('blocked people', () => {
  it('says so when nobody is blocked, and blocks by a whole username', async () => {
    await openBlocked(0)
    await settle(() => text().includes(tbl.section.empty), 'empty')
    expect(document.querySelectorAll('[data-slot="share-people"] > li')).toHaveLength(0)
    blockPeople(m!.fx.data, 1)
    m!.fx.data.area.blocks = []
    await click(button(tbl.section.add))
    await settle(() => !!block()?.querySelector('input'), 'the dialog')
    await type(block().querySelector('input')!, '@nobody-at-all')
    await click(button(tbl.dialog.confirm, block()))
    await settle(() => block().textContent!.includes(tbl.dialog.nobody), 'nobody')
    await type(block().querySelector('input')!, '@blocked1')
    await click(button(tbl.dialog.confirm, block()))
    await settle(() => text().includes('@blocked1') && !document.querySelector('[data-slot="block-dialog"]'), 'listed')
  })

  it('holds a hundred: a few, then all of them, with a search; unblocking asks nothing', async () => {
    await openBlocked(100)
    await settle(() => text().includes(tbl.section.viewAll(100)), 'view all')
    const rows = () => document.querySelectorAll('[data-slot="share-people"] > li')
    expect(rows()).toHaveLength(6)
    await click(button(tbl.section.viewAll(100)))
    expect(rows()).toHaveLength(100)
    await type(document.querySelector<HTMLInputElement>('input[type="search"]')!, 'blocked77')
    await settle(() => rows().length === 1, 'found')
    await click(rows()[0]!.querySelector('button'))
    await settle(() => m!.fx.data.area.blocks.length === 99, 'unblocked')
  })
})

describe('an invitation to a space', () => {
  it('is answered from the notice, which leads nowhere before it', async () => {
    let space = ''
    m = await mount(
      <SidebarProvider>
        <NotificationsPage />
      </SidebarProvider>,
      {
        signIn: true,
        fixtures: { mode: 'accounts' },
        entries: (fx) => {
          space = inviteMe(fx.data).space
          return ['/notifications']
        },
      },
    )
    await settle(() => !!button(tbl.invites.accept), 'the answers')
    expect(document.querySelector(`a[href*="${space}"]`)).toBeNull()
    await click(button(tbl.invites.accept))
    await settle(() => !!document.querySelector(`a[href*="${space}"]`), 'the way in')
    expect(button(tbl.invites.accept)).toBeUndefined()
  })

  it('stands above the list of spaces, and declining takes it away', async () => {
    m = await mount(
      <SidebarProvider>
        <AllSpacesPage />
      </SidebarProvider>,
      {
        signIn: true,
        fixtures: { mode: 'accounts' },
        entries: (fx) => {
          inviteMe(fx.data, 'olive', 'viewer', 'Trip')
          return ['/spaces']
        },
      },
    )
    await settle(() => !!button(tbl.invites.decline), 'the invitation')
    expect(text()).toContain(tbl.invites.sentence('名 olive', 'Trip', tbl.invites.roles.viewer))
    await click(button(tbl.invites.decline))
    await settle(() => !document.querySelector('[data-slot="space-invitations"] li'), 'gone')
    expect(m!.fx.data.area.spaceInvites).toHaveLength(0)
  })
})

describe('an invitation that was sent to an address', () => {
  const openSpaces = async (entry: string, seed: (fx: import('@/api/fixtures/server').FixtureServer) => void) => {
    m = await mount(
      <SidebarProvider>
        <AllSpacesPage />
      </SidebarProvider>,
      {
        signIn: true,
        fixtures: { mode: 'accounts' },
        entries: (fx) => {
          seed(fx)
          return [entry]
        },
      },
    )
  }

  it('says before accepting who will see whose address it is, and accepting takes it', async () => {
    let space = ''
    await openSpaces('/spaces', (fx) => {
      const owner = addPerson(fx.data, 'olive')
      space = sharedSpace(fx.data, 'owner', 'Trip').info.id
      fx.data.admin.otherSpaces.push(...fx.data.spaces.filter((s) => s.info.id === space))
      fx.data.spaces = fx.data.spaces.filter((s) => s.info.id !== space)
      fx.data.area.members[space] = [{ userId: owner.id, role: 'owner' }]
      inviteTo(fx.data, space, fx.data.auth.users[0]!.email, 'viewer', { by: owner.id })
    })
    await settle(() => !!button(tbl.invites.accept), 'the invitation')
    expect(text()).toContain(tbl.members.acceptNote('名 olive', m!.fx.data.auth.users[0]!.email))
    await click(button(tbl.invites.accept))
    await settle(() => !document.querySelector('[data-slot="space-invitations"] li'), 'gone')
    expect(m!.fx.data.area.addressInvites).toHaveLength(0)
  })

  it('says, at the address its mail has, that nothing waits', async () => {
    await openSpaces('/spaces?invited=1', () => {})
    await settle(() => text().includes(tbl.invites.nothing), 'the words')
  })

  it('says nothing of it where one waits, or at the plain address', async () => {
    await openSpaces('/spaces?invited=1', (fx) => void inviteMe(fx.data))
    await settle(() => !!button(tbl.invites.accept), 'the invitation')
    expect(text()).not.toContain(tbl.invites.nothing)
  })
})

describe('blocking by name', () => {
  it('takes a whole @username only, and says so for an address without asking', async () => {
    await openBlocked(0)
    await click(button(tbl.section.add))
    await settle(() => !!block()?.querySelector('input'), 'the dialog')
    await type(block().querySelector('input')!, 'someone@example.org')
    await click(button(tbl.dialog.confirm, block()))
    await settle(() => block().textContent!.includes(tbl.dialog.required), 'told')
    expect(m!.requests.some((r) => r.method === 'POST' && r.url === '/api/account/blocks')).toBe(false)
  })
})

describe('the block dialog', () => {
  it('goes on to what the two still share, and leaving takes its row', async () => {
    m = await mount(
      <SidebarProvider>
        <AllSpacesPage />
      </SidebarProvider>,
      {
        signIn: true,
        fixtures: { mode: 'accounts' },
        entries: (fx) => {
          shareSpace(fx, 'editor', 'Shared trip', 'olive')
          inviteMe(fx.data, 'olive', 'viewer', 'Another')
          return ['/spaces']
        },
      },
    )
    await settle(() => !!button(tbl.invites.decline), 'the invitation')
    await pickFromMenu(document.querySelector('[data-slot="space-invitations"] li'), tbl.menu.block)
    await settle(() => !!block(), 'the question')
    expect(block().textContent).toContain(tbl.dialog.home('名 olive'))
    await click(button(tbl.dialog.confirm, block()))
    await settle(() => !!block().querySelector('[data-slot="block-left"]'), 'the list')
    expect(block().textContent).toContain('Shared trip')
    await click(button(tbl.left.leave, block()))
    await settle(() => !!document.querySelector('[role="alertdialog"]'), 'asked')
    await click(button(tbl.left.leave, document.querySelector('[role="alertdialog"]')!))
    await settle(() => !block().textContent!.includes('Shared trip'), 'left')
    expect(button(tbl.dialog.done, block())).toBeDefined()
  })
})
