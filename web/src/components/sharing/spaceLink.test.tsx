// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act, useContext, useState } from 'react'
import { Route, Routes } from 'react-router'
import { refreshSpaceAccess, useCanExport, useChecks, useDaily, useSeesHistory, useSpaces } from '@/api/hooks'
import { spaceApi, type ApiError } from '@/api/client'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { foreignSpace } from '@/api/fixtures/data/scenes'
import type { SharingAccess } from '@/api/fixtures/data/sharing'
import type { FixtureServer } from '@/api/fixtures/server'
import type { SpaceInfo } from '@/api/types'
import { apiErrorText } from '@/i18n/apiErrors'
import { storePace } from '@/editor/saveController'
import { FileOpsProvider } from '@/components/files/FileOps'
import HomePage from '@/components/home/HomePage'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SpaceGate } from '@/components/layout/SpaceGate'
import { TenantProvider } from '@/components/layout/TenantProvider'
import { SidebarProvider } from '@/components/ui/sidebar'
import { onButton } from '@/i18n/menuWords'
import { tps } from '@/i18n/pageSharing'
import { tsh } from '@/i18n/sharing'
import { tu } from '@/i18n/usage'
import LinkPage from '@/pages/shared/LinkPage'
import SharedWithMePage from '@/pages/SharedWithMePage'
import { click, installDomShims, locationText, mount, settle, type FxMounted } from '@/testing/harness'
import { LostAccess } from './lostAccess'
import { MembersAccess } from './MembersAccess'
import { ShareDialog } from './ShareDialog'

// A whole space opened by its link (docs/api.md, "A whole space by its link"): what its members choose, and what who
// came by the link is shown.

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  window.history.replaceState(null, '', '/')
})

const LINK = { id: '01FSPLINK1', key: 'k3yk3yk3yk3yk3yk3yk3y_' }
let id = ''

const text = () => document.body.textContent ?? ''
const says = (words: string) => settle(() => text().includes(words), words)
const button = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('button, a')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === label,
  )
const choices = () => [...document.querySelectorAll('[role="menuitemradio"]')]
// What the dialog's button puts on the clipboard: the address is shown nowhere.
async function copied() {
  let put = ''
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: async (v: string) => void (put = v) },
  })
  const copy = () =>
    [...document.querySelectorAll('[data-slot="share-dialog-footer"] button')].find((b) =>
      b.textContent?.startsWith(tsh.copyLink),
    )
  await settle(() => copy() !== undefined, 'the button')
  await click(copy())
  return put
}
const me = (fx: FixtureServer) => fx.data.auth.users.find((u) => u.username === MOCK_ADMIN.username)!.id

// A space of the signed-in person, which they manage.
function ownSpace(fx: FixtureServer, access: SharingAccess = 'none') {
  const made = fx.call('POST', '/api/spaces', { name: 'Team' }).body as { id: string }
  const s = fx.data.spaces.find((x) => x.info.id === made.id)!
  s.access = access
  if (access === 'linkRead') s.sharing = { link: { ...LINK, ends: null }, openers: [] }
  return (id = made.id)
}

// Somebody else's space, which the signed-in person opened by its link.
function linked(fx: FixtureServer, access: SharingAccess = 'linkRead') {
  const s = foreignSpace(fx, '手册')
  s.access = access
  s.sharing = {
    link: { ...LINK, ends: null },
    openers: [{ user: me(fx), at: Date.now(), link: LINK.id, blocked: false }],
  }
  id = s.info.id
  return s
}

function Own({ members }: { members?: boolean }) {
  const [open, setOpen] = useState(true)
  const space = useSpaces().data?.spaces.find((s) => s.id === id)
  if (!space) return null
  return members ? <MembersAccess space={space} /> : <ShareDialog open={open} onOpenChange={setOpen} space={space} />
}

async function own(access: SharingAccess, opts: { members?: boolean; before?: (fx: FixtureServer) => void } = {}) {
  m = await mount(
    <TenantProvider>
      <Routes>
        <Route path="/s/:space" element={<Own members={opts.members} />} />
      </Routes>
    </TenantProvider>,
    {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        ownSpace(fx, access)
        opts.before?.(fx)
        return [`/s/${id}`]
      },
    },
  )
  await settle(() => document.querySelector('[data-slot="general-who"]') !== null, 'the access')
}

async function chooseWho(name: string) {
  await click(document.querySelector('[data-slot="general-who"]'))
  await settle(() => choices().length > 0, 'the choices')
  return choices().find((e) => e.textContent?.startsWith(name))!
}

describe('the Share dialog of a space', () => {
  it('opens it by its link only after asking, saying what becomes readable', async () => {
    await own('none')
    await click(await chooseWho(tps.who.signedIn))
    await says(tsh.linkText('Team'))
    expect(m!.requests.filter((r) => r.method === 'PATCH')).toHaveLength(0)
    await click(button(tps.ask.signedIn.confirm))
    await says(tps.renew)
    expect(await copied()).toContain('/l/')
    expect(text()).toContain(tps.openedNone)
  })

  it('replaces the link after asking', async () => {
    await own('linkRead')
    await says(tps.renew)
    expect(await copied()).toContain(LINK.id)
    await click(button(tps.renew))
    await says(tps.ask.renew.title)
    expect(m!.requests.some((r) => r.url.endsWith('/sharing/link/renew'))).toBe(false)
    await click(button(tps.ask.renew.confirm))
    await settle(() => m!.requests.some((r) => r.url.endsWith('/sharing/link/renew')), 'renewed')
    await settle(() => button(tps.renew) !== undefined, 'the dialog')
    expect(await copied()).not.toContain(LINK.id)
  })

  it('shows what the site forbids, and does not offer it', async () => {
    await own('none', {
      before: (fx) =>
        void (fx.data.admin.settings.find((s) => s.key === 'sharing.maxOpen')!.site.value = 'organization'),
    })
    const item = await chooseWho(tps.who.signedIn)
    expect(item.getAttribute('aria-disabled')).toBe('true')
    expect(item.textContent).toContain(tsh.notAllowedBySite)
  })

  it('leads there from the members of a space open by its link', async () => {
    await own('linkRead', { members: true })
    await settle(() => button(onButton(tsh.share)) !== undefined, 'share')
    await click(button(onButton(tsh.share)))
    await says(tps.openedNone)
  })
})

function Inside() {
  const lost = useContext(LostAccess)
  const history = useSeesHistory()
  const copies = useCanExport()
  useChecks('')
  useDaily('2026-12-30', 0, 0, 'en-US')
  return (
    <p data-slot="inside" data-history={history} data-copies={copies}>
      {lost ? 'lost' : 'here'}
    </p>
  )
}
const inside = () => document.querySelector('[data-slot="inside"]')?.textContent
const seen = () => {
  const at = document.querySelector<HTMLElement>('[data-slot="inside"]')!.dataset
  return { history: at.history === 'true', copies: at.copies === 'true' }
}
const notice = () => document.querySelector('[data-slot="open-space-notice"]')

async function visit(access: SharingAccess, path = '', change: (info: SpaceInfo) => void = () => {}) {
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
        change(linked(fx, access).info)
        return [`/s/${id}${path}`]
      },
    },
  )
  await settle(() => inside() === 'here' && notice() !== null, 'the space')
}

describe('a space the person has by its link', () => {
  it('shows a reader no history, no copy where none is made, and asks nothing that is not theirs', async () => {
    await visit('linkRead')
    expect(notice()!.textContent).toContain(tsh.byLinkRead)
    expect(seen()).toEqual({ history: false, copies: false })
    expect(m!.requests.filter((r) => /\/(checks|daily)\b/.test(r.url))).toEqual([])
  })

  it('says it is over a quota in one line, with no numbers and no second line', async () => {
    await visit('linkEdit', '', (info) => {
      info.readOnly = { quota: 'bytes', scope: 'tenant', limit: 0, used: 0 }
    })
    await settle(() => document.querySelector('[data-slot="readonly-bar"]') !== null, 'the bar')
    const bar = document.querySelector('[data-slot="readonly-bar"]')!
    expect(bar.textContent).toBe(tu.readOnly.title('bytes', 'tenant'))
    // The mark, and the words' box with the title alone.
    expect(bar.children).toHaveLength(2)
    expect(bar.lastElementChild!.children).toHaveLength(1)
  })

  it('lets an editor see the history', async () => {
    await visit('linkEdit')
    expect(notice()!.textContent).toContain(tsh.byLinkEdit)
    expect(seen().history).toBe(true)
  })

  it('is told how long an editor waits between two stores', async () => {
    await visit('linkEdit')
    const space = m!.fx.call('GET', `/api/spaces/${id}`).body as { space: SpaceInfo }
    expect(space.space.storeAfter).toBe(6)
    expect(storePace(6)).toEqual({ debounceMs: 6000, maxWaitMs: 12000 })
  })

  it('is told the most one change may cover, with nothing about trying later', async () => {
    await visit('linkEdit')
    const ids = Array.from({ length: 13 }, (_, i) => `page${i}`)
    const refused = await spaceApi(id)
      .batchPages({ op: 'delete', ids })
      .then(
        () => null,
        (e: ApiError) => e,
      )
    expect(refused!.code).toBe('link_pages_limit')
    expect(refused!.message).toBe(apiErrorText('link_pages_limit', { max: '12' }))
    expect(refused!.message).toContain('12')
    expect(refused!.message).not.toMatch(/later|稍后/)
  })

  it('keeps the page that is open when the link is replaced', async () => {
    await visit('linkRead', '/p/01PAGE')
    m!.fx.data.spaces.find((s) => s.info.id === id)!.sharing!.link!.id = '01FSPLINK2'
    // The next request of the page is refused.
    await act(async () => void refreshSpaceAccess(m!.qc, id, false))
    await settle(() => inside() === 'lost', 'without access')
  })
})

describe('the home of a space', () => {
  async function home(access: SharingAccess, mine: boolean) {
    m = await mount(
      <SidebarProvider>
        <QuickCaptureProvider>
          <FileOpsProvider>
            <Routes>
              <Route path="/s/:space" element={<HomePage />} />
            </Routes>
          </FileOpsProvider>
        </QuickCaptureProvider>
      </SidebarProvider>,
      {
        signIn: true,
        fixtures: { mode: 'accounts' },
        entries: (fx) => [`/s/${mine ? ownSpace(fx, access) : linked(fx, access).info.id}`],
      },
    )
    await settle(() => document.querySelector('h1') !== null, 'the home')
  }
  const share = () => button(onButton(tsh.share))

  it('offers Share to a member, and not to who has the link only', async () => {
    await home('none', true)
    await settle(() => share() !== undefined, 'the button')
    await m!.unmount()
    await home('linkEdit', false)
    await act(async () => new Promise((r) => setTimeout(r, 200)))
    expect(share()).toBeUndefined()
  })
})

describe('the link of a space', () => {
  async function open(signIn: boolean) {
    m = await mount(null, {
      signIn,
      fixtures: { mode: 'accounts' },
      routes: [
        { path: '/l/:link', element: <LinkPage /> },
        { path: '/s/:space', element: <p>the space</p> },
      ],
      entries: (fx) => {
        linked(fx)
        window.history.replaceState(null, '', `/l/${LINK.id}#${LINK.key}`)
        return [`/l/${LINK.id}`]
      },
    })
  }

  it('leads a signed-in person into the space', async () => {
    await open(true)
    await says('the space')
    expect(locationText()).toBe(`/s/${id}/`)
  })

  it('asks a stranger to sign in first', async () => {
    await open(false)
    await says(tps.reader.signInTitle)
    expect(sessionStorage.getItem('pb.link')).toContain(LINK.id)
  })
})

describe('Shared with me', () => {
  it('lists a space opened by its link, and takes it out after asking', async () => {
    const page = (
      <SidebarProvider>
        <SharedWithMePage />
      </SidebarProvider>
    )
    m = await mount(page, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        linked(fx)
        return ['/shared']
      },
    })
    await says('手册')
    expect(text()).toContain(tps.shared.space)
    await click(button(tps.shared.removeNamed('手册')))
    await says(tps.shared.removeSpaceText('手册'))
    await click(button(tps.shared.removeConfirm))
    await says(tps.shared.empty)
    expect(m.requests.some((r) => r.method === 'DELETE' && r.url.endsWith(`/api/shared/${id}/me`))).toBe(true)
  })
})
