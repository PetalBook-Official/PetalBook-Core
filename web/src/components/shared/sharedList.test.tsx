// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { foreignSpace } from '@/api/fixtures/data/scenes'
import type { SpaceData } from '@/api/fixtures/data/model'
import type { FixtureServer } from '@/api/fixtures/server'
import { SpaceGate } from '@/components/layout/SpaceGate'
import { TenantProvider } from '@/components/layout/TenantProvider'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import { tps } from '@/i18n/pageSharing'
import SharedWithMePage from '@/pages/SharedWithMePage'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { setWidth } from '@/testing/phoneApp'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const PAGE = '01FPLAN001'
let space = ''

// A page of somebody else's space that the person opened by its link.
function opened(fx: FixtureServer) {
  const s = foreignSpace(fx, 'Layoffs 2027')
  space = s.info.id
  s.pages.push({ id: PAGE, folder: '', file: 'Plan.md', meta: { title: 'Plan' }, body: 'Agenda', updated: 0 })
  const me = fx.data.auth.users.find((u) => u.username === MOCK_ADMIN.username)!.id
  ;(s.pageSharing ??= {})[PAGE] = {
    who: 'signedIn',
    link: { id: '01FLINK001', key: 'k', ends: null },
    openers: [{ user: me, at: Date.now(), link: '01FLINK001', blocked: false }],
  }
  return s
}

const invite = (s: SpaceData) => {
  const at = Date.now()
  const all = { access: 'read' as const, at, sent: at, expires: at + 864e5, by: '' }
  s.pageSharing![PAGE] = {
    who: 'members',
    link: null,
    openers: [],
    invited: [{ id: '01FINV0001', email: 'me@example.org', ...all }],
  }
}

async function show(at: () => string, admin = false, scene?: (s: SpaceData, me: string) => void) {
  m = await mount(
    <TenantProvider>
      <SidebarProvider>
        <Routes>
          <Route path="/shared" element={<SharedWithMePage />} />
          <Route path="/s/:space" element={<SpaceGate />}>
            <Route path="p/:id" element={<p>editor</p>} />
          </Route>
        </Routes>
      </SidebarProvider>
    </TenantProvider>,
    {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        const me = fx.data.auth.users.find((u) => u.username === MOCK_ADMIN.username)!
        const s = opened(fx)
        scene?.(s, me.id)
        Object.assign(me, {
          email: 'me@example.org',
          emailVerified: true,
          siteAdmin: admin,
          role: admin ? 'admin' : 'member',
          ...(admin ? {} : { permissions: [] }),
        })
        return [at()]
      },
    },
  )
}

const text = () => document.body.textContent ?? ''
const says = (words: string) =>
  settle(() => text().includes(words), words).catch((e) => {
    console.error(
      text().slice(0, 1500),
      m?.requests.map((r) => r.method + ' ' + r.url),
    )
    throw e
  })

describe('Shared with me', () => {
  it('lists the pages opened by a link and removes one after asking', async () => {
    await show(() => '/shared')
    await says('Plan')
    expect(document.querySelector('[data-slot="shared-with-me"] a')?.getAttribute('href')).toBe(`/s/${space}/p/${PAGE}`)
    expect(text()).not.toContain('Layoffs')
    await click(document.querySelector(`[aria-label="${tps.shared.removeNamed('Plan')}"]`))
    await says(tps.shared.removeText('Plan'))
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === tps.shared.removeConfirm))
    await says(tps.shared.empty)
  })

  it('says who shared a page by name, and that leaving it ends the access', async () => {
    await show(
      () => '/shared',
      false,
      (s, me) => {
        s.pageSharing![PAGE] = {
          who: 'members',
          link: null,
          openers: [],
          people: [{ user: me, access: 'edit', at: 0, by: me }],
        }
      },
    )
    await settle(() => !!document.querySelector('a[href*="/p/"]'), 'the list')
    expect(text()).toContain(tps.shared.canEdit)
    await click(document.querySelector(`[aria-label="${tps.shared.removeNamed('Plan')}"]`))
    await says(tps.shared.leaveText('Plan'))
  })

  it('shows an invitation without the title of the page, and takes the page in when it is accepted', async () => {
    await show(() => '/shared', false, invite)
    await says(tps.shared.sentTo('me@example.org'))
    const list = () => document.querySelector('[data-slot="shared-with-me"]')?.textContent ?? ''
    expect(list()).not.toContain('Plan')
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === tps.shared.accept))
    await settle(() => list().includes('Plan') && !text().includes(tps.shared.sentTo('me@example.org')), 'the page')
  })
})

describe('a whole space in the list', () => {
  const whole = (s: SpaceData, me: string) => {
    s.info.icon = { emoji: '🌸' }
    s.access = 'linkRead'
    s.sharing = {
      link: { id: '01FSPLINK1', key: 'k', ends: null },
      openers: [{ user: me, at: Date.now(), link: '01FSPLINK1', blocked: false }],
    }
  }
  const row = () => document.querySelector(`[data-slot="shared-with-me"] a[href="/s/${space}/"]`)

  it('has the icon of the space, which the list itself does not carry', async () => {
    await show(() => '/shared', false, whole)
    await settle(() => row()?.querySelector('[data-slot="space-icon"]')?.textContent === '🌸', 'the icon')
    expect(row()!.querySelector('[data-slot="space-plain"]')).toBeNull()
  })

  it('has the book where the space has no icon', async () => {
    await show(
      () => '/shared',
      false,
      (s, me) => {
        whole(s, me)
        s.info.icon = null
      },
    )
    await settle(() => !!row()?.querySelector('[data-slot="space-plain"]'), 'the book')
    expect(row()!.querySelector('[data-slot="space-icon"]')).toBeNull()
  })
})

describe('an invitation', () => {
  it('is answered at the address of the page, and accepting it opens the page', async () => {
    await show(() => `/s/${space}/p/${PAGE}`, false, invite)
    await says(tps.reader.accept)
    expect(text()).not.toContain('Agenda')
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === tps.reader.accept))
    await says('Agenda')
  })

  it('for another address says which account to use', async () => {
    await show(
      () => `/s/${space}/p/${PAGE}?invited=1`,
      false,
      (s) => {
        invite(s)
        s.pageSharing![PAGE].invited![0].email = 'other@example.org'
      },
    )
    await says(tps.reader.noInvitationTitle)
    expect(text()).not.toContain('other@example.org')
  })

  it('that is not wanted is gone', async () => {
    await show(() => `/s/${space}/p/${PAGE}`, false, invite)
    await says(tps.reader.decline)
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === tps.reader.decline))
    await settle(
      () => m!.fx.data.spaces.find((s) => s.info.id === space)!.pageSharing![PAGE].invited![0].declined === true,
      'the answer',
    )
  })
})

describe('the address of a page in a space the person does not have', () => {
  it('shows the page shared with them, alone', async () => {
    await show(() => `/s/${space}/p/${PAGE}`)
    await says('Agenda')
    expect(text()).not.toContain('Layoffs')
    expect(text()).not.toContain('editor')
  })

  it('has its title once over the text on a phone, and in the bar only as the capsule', async () => {
    setWidth(375)
    await show(() => `/s/${space}/p/${PAGE}`)
    await says('Agenda')
    expect(document.querySelector('header [data-slot="bar-page-title"]')?.textContent).toBe('Plan')
    expect(document.querySelectorAll('h1')).toHaveLength(1)
    setWidth(1024)
  })

  it('shows it to an administrator of the site too, who reads nothing of the space without a view', async () => {
    await show(() => `/s/${space}/p/${PAGE}`, true)
    await says('Agenda')
  })

  it('is not found for a page that is not', async () => {
    await show(() => `/s/${space}/p/01FNOTHING`)
    await says(t.editor.spaceMissing)
  })
})
