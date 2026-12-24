// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { foreignSpace } from '@/api/fixtures/data/scenes'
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

async function show(at: () => string, admin = false) {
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
        opened(fx)
        Object.assign(
          fx.data.auth.users.find((u) => u.username === MOCK_ADMIN.username)!,
          {
            siteAdmin: admin,
            role: admin ? 'admin' : 'member',
            ...(admin ? {} : { permissions: [] }),
          },
        )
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
