// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished } from 'vitest'
import { act, useState } from 'react'
import { Route, Routes } from 'react-router'
import { useSpaces } from '@/api/hooks'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { openedSpace } from '@/api/fixtures/data/scenes'
import type { FixtureServer } from '@/api/fixtures/server'
import type { SpaceInfo } from '@/api/types'
import { NewSpaceDialog } from '@/components/layout/NewSpaceDialog'
import { TenantProvider } from '@/components/layout/TenantProvider'
import { OpenSpaces } from '@/components/spaces/OpenSpaces'
import { t } from '@/i18n'
import { tsh } from '@/i18n/sharing'
import { forgetViewAs, startViewAs } from '@/lib/viewAs'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { MembersAccess } from './MembersAccess'
import { OpenSpaceNotice } from './OpenSpaceNotice'
import { ShareDialog } from './ShareDialog'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  forgetViewAs()
})

const ORG = '01TNSHARE1'
const SHARED = '01FSHARED1'

const body = () => document.body.textContent ?? ''
const button = (label: string) =>
  [...document.querySelectorAll('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === label,
  )
const site = (fx: FixtureServer, key: string) => fx.data.admin.settings.find((s) => s.key === key)!.site

// The person is a member of Acme and in it.
function joinAcme(fx: FixtureServer) {
  const d = fx.data
  d.admin.tenants.push({ ...d.admin.tenants[0], id: ORG, slug: 'acme', name: 'Acme', default: false })
  d.admin.members[ORG] = [
    {
      userId: d.auth.users.find((u) => u.username === MOCK_ADMIN.username)!.id,
      role: 'member',
      via: 'created',
      state: 'active',
      emergency: false,
      joined: '2026-11-01T00:00:00Z',
    },
  ]
  d.auth.currentTenant = ORG
}

function teamSpace(fx: FixtureServer, access: 'none' | 'read' | 'edit') {
  joinAcme(fx)
  const made = fx.call('POST', '/api/spaces', { name: 'Team' }).body as { id: string }
  const s = fx.data.spaces.find((x) => x.info.id === made.id)!
  s.info.id = SHARED
  s.tenant = ORG
  s.access = access
}

function WithSpace({ show }: { show: (space: SpaceInfo) => React.ReactNode }) {
  const space = useSpaces().data?.spaces.find((s) => s.id === SHARED)
  return space ? show(space) : null
}

async function mountSpace(
  access: 'none' | 'read' | 'edit',
  show: (space: SpaceInfo) => React.ReactNode,
  scene: (fx: FixtureServer) => void = () => {},
) {
  m = await mount(
    <TenantProvider>
      <Routes>
        <Route path="/s/:space" element={<WithSpace show={show} />} />
      </Routes>
    </TenantProvider>,
    {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        teamSpace(fx, access)
        scene(fx)
        return [`/s/${SHARED}`]
      },
    },
  )
}

function Shared({ space, page }: { space: SpaceInfo; page?: string }) {
  const [open, setOpen] = useState(true)
  return <ShareDialog open={open} onOpenChange={setOpen} space={space} page={page} />
}

describe('the new space dialog where every space is forced open', () => {
  it('says who will see the space', async () => {
    const dialog = (
      <TenantProvider>
        <NewSpaceDialog open onOpenChange={() => {}} onCreated={() => {}} />
      </TenantProvider>
    )
    m = await mount(dialog, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        joinAcme(fx)
        Object.assign(site(fx, 'sharing.spaceDefault'), { value: 'organizationRead', lower: { mode: 'lock' } })
        // An address of a space keeps the tab in its organization.
        return ['/s']
      },
    })
    await settle(() => body().includes(tsh.read('Acme')), 'who can read')
    expect(body()).toContain(tsh.forced)
    expect(document.querySelector('[data-slot="general-who"]')).toBeNull()
  })
})

describe('a limited space', () => {
  it('says what counts now', async () => {
    await mountSpace(
      'edit',
      (s) => <Shared space={s} />,
      (fx) => void (site(fx, 'sharing.maxEdit').value = 'members'),
    )
    await settle(() => body().includes(tsh.limitedBySite(tsh.read('Acme'))), 'what counts')
    // The choice kept is shown; in its menu it cannot be made, and says why.
    const what = document.querySelector('[data-slot="general-what"]')
    expect(what!.textContent).toBe(tsh.canEdit)
    await click(what)
    await settle(() => document.querySelector('[role="menuitemradio"]') !== null, 'the choices')
    const edit = [...document.querySelectorAll('[role="menuitemradio"]')].at(-1)!
    expect(edit.textContent).toBe(tsh.canEdit + tsh.notAllowedBySite)
    expect(edit.getAttribute('aria-disabled')).toBe('true')
  })

  it('keeps the step that is not allowed in the menu, with the reason', async () => {
    await mountSpace(
      'none',
      (s) => <Shared space={s} />,
      (fx) => {
        fx.data.admin.tenantRules[ORG] = {
          'sharing.maxOpen': { value: 'members', lower: { mode: 'tighten' }, inEffect: true, siteLocked: false },
        }
      },
    )
    await settle(() => document.querySelector('[data-slot="general-who"]') !== null, 'the access')
    await click(document.querySelector('[data-slot="general-who"]'))
    await settle(() => document.querySelector('[role="menuitemradio"]') !== null, 'the choices')
    const org = [...document.querySelectorAll('[role="menuitemradio"]')].at(-1)!
    expect(org.textContent).toBe(tsh.whoOrganization('Acme') + tsh.notAllowedByOrganization)
    expect(org.getAttribute('aria-disabled')).toBe('true')
  })
})

describe('the Share dialog of a page', () => {
  it('says the access is for the whole space', async () => {
    await mountSpace('read', (s) => <Shared space={s} page="Plan" />)
    await settle(() => document.querySelector('[data-slot="general-who"]') !== null, 'the access')
    expect(body()).toContain(tsh.spaceAccess('Team'))
    expect(body()).toContain(tsh.allPages)
    expect(document.querySelector('[data-slot="general-who"]')!.getAttribute('aria-label')).toContain('Team')
    await settle(() => body().includes(tsh.spaceMembers('Team')), 'the members, as one row')
    expect(body()).toContain(tsh.countByRole(1))
    expect(document.querySelector('[data-slot="share-people"]')).toBeNull()
  })
})

describe('the question in the members of a space', () => {
  it('keeps its words while it closes', async () => {
    // The dialog stays for as long as its way out takes, as in a browser.
    Object.assign(Element.prototype, {
      getAnimations: () => [{ finished: new Promise(() => {}), playState: 'running', pending: false }],
    })
    onTestFinished(() => void delete (Element.prototype as { getAnimations?: unknown }).getAnimations)
    await mountSpace('none', (s) => <MembersAccess space={s} />)
    await settle(() => document.querySelector('[data-slot="general-who"]') !== null, 'the access')
    await click(document.querySelector('[data-slot="general-who"]'))
    await settle(() => document.querySelector('[role="menuitemradio"]') !== null, 'the choices')
    const all = [...document.querySelectorAll('[role="menuitemradio"]')]
    await click(all.find((e) => e.textContent?.startsWith(tsh.whoOrganization('Acme'))))
    await settle(() => body().includes(tsh.openText('Acme')), 'the question')
    await click(button(tsh.cancel))
    await act(async () => new Promise((r) => setTimeout(r, 50)))
    const dialog = document.querySelector('[role="alertdialog"]')
    expect(dialog?.textContent).toContain(tsh.openText('Acme'))
  })
})

describe('the list of open spaces', () => {
  async function list(delay?: (method: string, url: string) => number) {
    m = await mount(<OpenSpaces org="Acme" />, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      delay,
      entries: (fx) => {
        joinAcme(fx)
        openedSpace(fx, ORG)
        return ['/spaces?tab=open']
      },
    })
    await settle(() => document.querySelector('[data-slot="open-space-row"]') !== null, 'the rows')
  }
  const mark = () => document.querySelector<HTMLButtonElement>('[data-slot="open-space-row"] button')

  it('keeps one button, with the focus, through adding and removing', async () => {
    // The open list answers after the person's own list.
    await list((_m, url) => (url.includes('/spaces/open') ? 80 : 0))
    const name = mark()!.getAttribute('aria-label')!
    const first = mark()!
    first.focus()
    let gone = 0
    let again = 0
    const labels: string[] = []
    const watch = new MutationObserver(() => {
      if (mark() !== first) gone++
      const l = mark()?.getAttribute('aria-label') ?? ''
      if (labels.at(-1) !== l) labels.push(l)
      if (mark()?.hasAttribute('disabled')) again++
    })
    watch.observe(document.body, { subtree: true, childList: true, attributes: true })
    for (let i = 0; i < 2; i++) {
      const before = mark()!.getAttribute('aria-label')
      await click(mark())
      await settle(() => mark()?.getAttribute('aria-label') !== before && !mark()!.ariaBusy, 'the change')
      await act(async () => new Promise((r) => setTimeout(r, 200)))
      expect(document.activeElement).toBe(first)
    }
    watch.disconnect()
    expect(gone).toBe(0)
    // A disabled button loses the focus in a browser (jsdom keeps it).
    expect(again).toBe(0)
    // Each action changes the name once.
    expect(labels.filter((l) => l !== name)).toHaveLength(1)
  })

  it('keeps the search field when a search fails, and offers to try again', async () => {
    await list()
    const real = globalThis.fetch
    globalThis.fetch = async (input, init) =>
      String(input).includes('q=xy')
        ? new Response(JSON.stringify({ error: 'rate_limited', message: 'slow down' }), {
            status: 429,
            headers: { 'content-type': 'application/json' },
          })
        : real(input, init)
    const field = () => document.querySelector<HTMLInputElement>('input[type="search"]')
    const before = field()
    before!.focus()
    await type(before!, 'xy')
    await settle(() => body().includes(tsh.openLoadFailed), 'the failure')
    expect(field()).toBe(before)
    expect(document.activeElement).toBe(before)
    expect(button(t.list.retry)).toBeDefined()
    globalThis.fetch = real
  })
})

describe('the notice in a view as a person', () => {
  const space = {
    id: SHARED,
    name: 'Team',
    role: '',
    permissions: ['read'],
    personal: false,
    viaOrganization: true,
    openTo: { who: 'organization', access: 'read' },
  } as SpaceInfo

  it('names no organization it does not know, and offers nothing to change', async () => {
    startViewAs({ pathname: '/as/01VIEW' })
    m = await mount(<OpenSpaceNotice space={space} />, { fixtures: { mode: 'accounts' } })
    expect(body()).toContain(tsh.readNameless)
    expect(document.querySelectorAll('button')).toHaveLength(0)
  })

  it('offers nothing for a space that is already in the list', async () => {
    m = await mount(<OpenSpaceNotice space={{ ...space, added: true }} />, { fixtures: { mode: 'accounts' } })
    expect(document.querySelectorAll('[data-slot="open-space-notice"] button')).toHaveLength(0)
  })
})
