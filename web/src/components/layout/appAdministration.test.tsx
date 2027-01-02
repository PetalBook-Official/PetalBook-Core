// @vitest-environment jsdom
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountDeletionPlan } from '@/api/accountDeletion'
import { addNotification } from '@/api/fixtures/data/area'
import type { FixtureData } from '@/api/fixtures/data/model'
import type { SpaceInfo } from '@/api/types'
import { AdminGate } from '@/components/admin/AdminGate'
import { useConsolePath } from '@/components/admin/useConsolePath'
import NoticePage from '@/components/notifications/NoticePage'
import { NotificationRow } from '@/components/notifications/NotificationRow'
import { useHelpItems } from '@/components/onboarding/useHelpItems'
import SettingsRoute from '@/components/settings/SettingsRoute'
import { ReminderFields } from '@/components/todos/ReminderFields'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import { tda } from '@/i18n/deleteAccount'
import { ttd } from '@/i18n/todos'
import * as preload from '@/lib/preload'
import { reminderDraft } from '@/lib/reminderDraft'
import { at, boot, closeApp, enter, member } from '@/testing/appScene'
import { click, installDomShims, locationText, mount, settle, type FxMounted } from '@/testing/harness'
import { SpaceDisabled } from './SpaceDisabled'
import { UserMenu } from './UserMenu'

// In a session of an app nothing leads to the administration (docs/design/apps.md §6.5): what an administrator on the web
// is offered is not there, and where words say something they stay without their link.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const read = vi
  .spyOn(preload.chunks, 'admin')
  .mockImplementation(() => Promise.resolve({ default: () => null }) as never)
beforeEach(() => void read.mockClear())

const inApp = (d: FixtureData) => void (d.auth.client = 'app')
const open = async (ui: React.ReactNode, o: { app?: boolean; path?: string; data?: (d: FixtureData) => void } = {}) => {
  m = await mount(<SidebarProvider>{ui}</SidebarProvider>, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        if (o.app !== false) inApp(d)
        o.data?.(d)
      },
    },
    entries: [o.path ?? '/'],
  })
  return m
}
// The session is in, and what follows from it has been drawn.
const told = async () => {
  await settle(() => m!.qc.getQueryData(['session']) !== undefined, 'the session')
  await act(() => new Promise((r) => setTimeout(r, 50)))
}
const adminRequests = () => m!.requests.filter((r) => r.url.startsWith('/api/admin'))
const links = () => [...document.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '')
const adminLinks = () => links().filter((h) => /^\/admin(\/|\?|$)/.test(h))

// What the browser kept of an earlier visit: this person had the administration.
const remembered = () =>
  localStorage.setItem('pb.known.01FXADMIN1', JSON.stringify({ '0000000000': { console: true } }))

function Probe() {
  const path = useConsolePath()
  const help = useHelpItems()
  return (
    <p data-testid="probe">
      {String(path)}|{help.map((x) => x.key).join(',')}
    </p>
  )
}
const probe = () => document.querySelector('[data-testid="probe"]')?.textContent ?? ''

describe('the entry points', () => {
  it('are there for an administrator on the web', async () => {
    await open(<Probe />, { app: false })
    await settle(() => probe() === '/admin|tour,repo,admin', 'the entries')
  })

  it('are not there in an app, and what was remembered shows nothing, not for one frame', async () => {
    const seen: string[] = []
    remembered()
    function Every() {
      seen.push(String(useConsolePath()))
      return <Probe />
    }
    await open(<Every />)
    await settle(() => probe() === 'null|tour,repo', 'no entries')
    expect(new Set(seen)).toEqual(new Set(['null']))
    expect(adminRequests()).toEqual([])
  })

  it('leave the account menu without it, and read none of its code', async () => {
    remembered()
    await open(<UserMenu />)
    const trigger = () => document.querySelector<HTMLButtonElement>(`button[aria-label^="${t.userMenu.label}"]`)
    await settle(() => trigger() !== null, 'the menu')
    await click(trigger()!)
    await settle(() => document.querySelector('[role="menu"]') !== null, 'the menu open')
    expect(document.body.textContent).not.toContain(t.userMenu.admin)
    expect(read).not.toHaveBeenCalled()
  })
})

describe('an address of the administration in an app', () => {
  it('is an address that leads nowhere: nothing is asked and no code is read', async () => {
    await open(
      <Routes>
        <Route path="/admin/*" element={<AdminGate />} />
      </Routes>,
      { path: '/admin/users' },
    )
    await told()
    await settle(() => document.body.textContent!.includes(t.notFound), 'not found')
    expect(adminRequests()).toEqual([])
    expect(read).not.toHaveBeenCalled()
  })
})

const emergency = (d: FixtureData) =>
  addNotification(d, 'emergency_action', 'x', { username: 'u', name: 'U', action: 'sso_off' })

describe('a notice whose target is in the administration', () => {
  function Row({ onOpen }: { onOpen: () => void }) {
    return (
      <NotificationRow
        onOpen={onOpen}
        item={{ id: 'n1', kind: 'emergency_action', ref: '', payload: { name: 'U' }, read: false, at: null }}
      />
    )
  }

  it('is a link on the web', async () => {
    await open(<Row onOpen={() => undefined} />, { app: false })
    await settle(() => adminLinks().length === 1, 'the link')
  })

  it('is shown in an app, leads nowhere and can still be read', async () => {
    const onOpen = vi.fn()
    await open(<Row onOpen={onOpen} />)
    const row = () => document.querySelector<HTMLElement>('[data-slot="notification"]')
    await settle(() => row()?.tagName === 'BUTTON', 'the row')
    expect(links()).toEqual([])
    await click(row())
    await settle(() => m!.requests.some((r) => r.method === 'POST' && r.url.includes('/notifications')), 'read')
    expect(onOpen).toHaveBeenCalled()
  })

  it('opens the list from its own address in an app', async () => {
    m = await mount(
      <Routes>
        <Route path="/notifications/:id" element={<NoticePage />} />
        <Route path="*" element={<p>elsewhere</p>} />
      </Routes>,
      {
        signIn: true,
        fixtures: { mode: 'accounts', data: (d) => (inApp(d), emergency(d)) },
        entries: (fx) => [`/notifications/${fx.data.area.notifications.at(-1)!.id}`],
      },
    )
    await settle(() => locationText() === '/notifications', 'the list')
  })
})

describe('sentences that had a link to the administration', () => {
  const fields = () => (
    <ReminderFields draft={reminderDraft(null, false)} onDraft={() => undefined} emailAllowed="off" emailOffBy="site" />
  )
  const off = () => document.querySelector('[data-slot="reminder-email-off"]')

  it('why email is off: the link on the web', async () => {
    await open(fields(), { app: false })
    await settle(() => off()?.querySelector('a') != null, 'the link')
  })

  it('why email is off: the sentence alone in an app', async () => {
    await open(fields())
    await settle(() => off() !== null, 'the sentence')
    await told()
    expect(off()!.textContent).toBe(ttd.picker.emailOffSite)
    expect(links()).toEqual([])
  })

  it('a space that was switched off', async () => {
    await open(<SpaceDisabled space={{ id: 'S1', name: 'S', disabled: true } as SpaceInfo} />)
    await settle(() => document.body.textContent!.includes(t.spaces.disabledAdminHelp), 'the sentence')
    expect(adminLinks()).toEqual([])
    expect(document.body.textContent).not.toContain(t.spaces.disabledAdminLink)
  })

  it('what keeps the account from being deleted', async () => {
    await open(
      <Routes>
        <Route path="/settings/:section?" element={<SettingsRoute />} />
      </Routes>,
      { path: '/settings/profile' },
    )
    const plan: AccountDeletionPlan = {
      graceDays: 7,
      delete: [],
      transfer: [],
      leave: [],
      revoke: { tokens: 0, grants: 0, passkeys: 0, identities: 0, sessions: 1, connections: [] },
      groups: 0,
      bytes: 0,
      blockers: [
        { reason: 'last_admin', message: '' },
        { reason: 'last_org_admin', message: '', tenants: [{ id: 'T1', slug: 'acme', name: 'Acme' }] },
      ],
    }
    m!.fx.reply('GET', '/api/account/deletion', plan)
    await m!.qc.invalidateQueries({ queryKey: ['account', 'deletion'] })
    const box = () => document.querySelector('[data-slot="delete-account-blockers"]')
    // Delete account is one row; what keeps it from being done is said with the rest, on a press.
    await settle(() => document.querySelector('[data-delete-account-row]') !== null, 'the row')
    await click(document.querySelector('[data-delete-account-row]'))
    await settle(() => !!box()?.textContent?.includes('Acme'), 'the blockers')
    expect(box()!.textContent).toContain(tda.blockers.last_admin)
    expect(box()!.textContent).not.toContain(tda.toUsers)
    expect(box()!.querySelector('a')).toBeNull()
  })
})

describe('the app as a whole', () => {
  afterEach(closeApp)

  it('offers no console in the switcher, and reads no code of it on the way to its address', async () => {
    let acme = ''
    await boot(
      (d) => void (acme = member(d, 'acme', 'Acme', 'Acme space').id),
      '/',
      (d) => inApp(d),
    )
    await enter('Acme')
    await settle(() => at().startsWith('/o/acme'), 'the organization')
    await click(document.querySelector<HTMLElement>('[data-slot="switcher"]'))
    await settle(() => document.querySelector('[data-slot="space-org"]') !== null, 'the menu')
    await click(document.querySelector('[data-slot="space-org"]'))
    await settle(() => document.querySelector('[data-slot="org-step"]') !== null, 'the organizations')
    expect(document.querySelector('[data-action="manage"]')).toBeNull()
    await act(async () => {
      window.history.pushState({}, '', `/admin/t/${acme}/users`)
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await settle(() => document.body.textContent!.includes(t.notFound), 'not found')
    expect(read).not.toHaveBeenCalled()
  })
})
