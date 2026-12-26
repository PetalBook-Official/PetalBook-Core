// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { t } from '@/i18n'
import { tp } from '@/i18n/people'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { addPerson, inviteTo, shareSpace } from '@/api/fixtures/data/scenes'
import { tmo } from '@/i18n/moderation'
import { tbl } from '@/i18n/blocking'
import { tps } from '@/i18n/pageSharing'
import { onButton } from '@/i18n/menuWords'
import {
  chooseRole,
  click,
  installDomShims,
  mount,
  pickFromMenu,
  pickRole,
  roleMenu,
  settle,
  type,
  type FxMounted,
} from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// The members section of a space's settings, against the fixture server.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const routes = (
  <Routes>
    <Route path="/settings/:section?" element={<SettingsRoute />} />
  </Routes>
)
const dialog = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')
const panelText = () => dialog()?.textContent ?? ''
const button = (label: string) =>
  [...(dialog()?.querySelectorAll('button') ?? [])].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
  )
const rows = () => [...dialog()!.querySelectorAll('[data-slot="members-list"] li')].map((li) => li.textContent ?? '')
const sentToServer = () =>
  m!.requests.filter((r) => r.method !== 'GET' && r.url !== '/api/login').map((r) => `${r.method} ${r.url}`)

// The add dialog: it is in a portal, not in the settings dialog.
const adder = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]')
const adderButton = (label: string) =>
  [...(adder()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === label)

// Adds one person by the picker: opens the dialog, finds them, ticks them, sets the role, adds.
async function addViaPicker(query: string, role?: string) {
  await click(button(tbl.members.invite))
  await settle(() => adder() !== null, 'the add dialog')
  await type(adder()!.querySelector<HTMLInputElement>('#add-people-search')!, query)
  await settle(() => adder()!.querySelector('input[type="checkbox"]') !== null, 'a result')
  await click(adder()!.querySelector('input[type="checkbox"]'))
  if (role) await chooseRole(adder()!.querySelector('#add-people-role'), role)
  await click(adderButton(tbl.members.inviteSelected(1)))
  await settle(() => adder() === null, 'the dialog closed')
}

// An action of a row's menu.
async function rowAction(name: string, label: string) {
  await click(button(t.fmt.labeled(tp.list.more, name)))
  await settle(() => document.querySelector('[role="menuitem"]') !== null, 'the menu')
  await click([...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent?.trim() === label))
}

const confirmDemotion = async () => {
  await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
  await click(
    [...document.querySelectorAll('[role="alertdialog"] button')].find(
      (b) => b.textContent === t.members.demoteConfirm,
    ),
  )
}

const sides = () => dialog()!.querySelector<HTMLElement>('[data-slot="members-sides"]')
const side = (value: 'members' | 'invited') => sides()?.querySelector<HTMLButtonElement>(`[data-value="${value}"]`)
const showInvited = async () => {
  await settle(() => !!side('invited'), 'the switch')
  await click(side('invited'))
}

const invitedRows = () =>
  [...dialog()!.querySelectorAll('[data-slot="members-invited"] li')].map((li) => li.textContent ?? '')

// The signed-in administrator, owner of 'Team', with another person to add; Team is the space in use. With `already`,
// that person is a member of it in that role.
async function openAsOwner(already?: 'editor') {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      const space = (fx.call('POST', '/api/spaces', { name: 'Team' }).body as { id: string }).id
      const tang = addPerson(fx.data, 'tang')
      // Everyone is listed, so a part of a name finds them.
      fx.data.admin.settings.find((s) => s.key === 'people.homeSearch')!.site.value = 'all'
      if (already)
        fx.data.area.members[space] = [
          { userId: fx.data.auth.signedIn!, role: 'owner' },
          { userId: tang.id, role: already },
        ]
      localStorage.setItem('pb.space', space)
      return ['/settings/members']
    },
  })
  await settle(() => rows().length > 0 && button(tbl.members.invite) !== undefined, 'the members')
}

// Someone else's space, with the signed-in administrator in it as `role`.
async function openAs(role: 'editor' | 'viewer') {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      localStorage.setItem('pb.space', shareSpace(fx, role).space)
      return ['/settings/members']
    },
  })
  await settle(() => rows().length === 2, 'the members')
}

describe('the members section: an owner', () => {
  it('lists the members, owners first, marking the one who is looking', async () => {
    await openAsOwner()
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toContain(MOCK_ADMIN.name)
    expect(rows()[0]).toContain(t.members.you)
    expect(roleMenu(t.fmt.labeled(MOCK_ADMIN.name, t.members.role))!.textContent).toBe(t.roles.owner)
  })

  it('invites from the picker with a role, and the list shows them as invited', async () => {
    await openAsOwner()
    await addViaPicker('tang', t.roles.viewer)
    await showInvited()
    await settle(() => invitedRows().length === 1, 'the invitation')
    const sent = m!.requests.find((r) => r.method === 'POST' && r.url.endsWith('/members/batch'))!
    expect(JSON.parse(sent.body!)).toEqual({ rows: [{ user: 'tang', role: 'viewer' }], dryRun: false })
    expect(side('members')!.textContent).toBe(tbl.members.side(1))
    expect(invitedRows()[0]).toContain('名 tang')
    expect(invitedRows()[0]).toContain(tbl.members.invited)
    expect(invitedRows()[0]).toContain(t.roles.viewer)
  })

  it('withdraws an invitation after asking', async () => {
    await openAsOwner()
    await addViaPicker('tang')
    await showInvited()
    await settle(() => invitedRows().length === 1, 'the invitation')
    await rowAction('名 tang', tbl.members.withdraw)
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    expect(document.querySelector('[role="alertdialog"]')!.textContent).toContain(tbl.members.withdrawTitle('名 tang'))
    await click(
      [...document.querySelectorAll('[role="alertdialog"] button')].find(
        (b) => b.textContent === tbl.members.withdrawConfirm,
      ),
    )
    await settle(() => invitedRows().length === 0, 'withdrawn')
    expect(sentToServer().some((r) => r.startsWith('DELETE'))).toBe(true)
  })

  it('finds only people of the tenant, and marks the ones who are in the space already', async () => {
    await openAsOwner()
    await click(button(tbl.members.invite))
    await settle(() => adder() !== null, 'the add dialog')
    expect(adder()!.textContent).toContain(tbl.picker.allInvite)
    await type(adder()!.querySelector<HTMLInputElement>('#add-people-search')!, 'a')
    expect(adder()!.textContent).toContain(tp.minChars)
    await type(adder()!.querySelector<HTMLInputElement>('#add-people-search')!, MOCK_ADMIN.username)
    await settle(() => adder()!.textContent!.includes(tp.alreadyIn), 'the member marked')
    // The picker searches as the space (its tenant's people), not the caller's own tenant.
    expect(m!.requests.some((r) => /\/api\/spaces\/[^/]+\/people\?q=/.test(r.url))).toBe(true)
    expect(adder()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!.disabled).toBe(true)
    // Nothing is picked, so there is nothing to add.
    expect(adderButton(tbl.members.invite)!.disabled).toBe(true)
  })

  it('imports a file: checks it row by row first, then adds what can be added', async () => {
    await openAsOwner()
    await click(button(tbl.members.invite))
    await settle(() => adder() !== null, 'the add dialog')
    await click([...adder()!.querySelectorAll('[role="tab"]')].find((b) => b.textContent === tp.tabCsv))
    const csv = 'user,role\ntang,viewer\nnobody,editor\nother-person,viewer\n,viewer'
    await type(adder()!.querySelector<HTMLTextAreaElement>('textarea')!, csv)
    await click(adderButton(tp.csv.check))
    await settle(() => adder()!.textContent!.includes(tp.status.not_found), 'the check')
    const text = adder()!.textContent!
    expect(text).toContain(tp.status.invited)
    // Another organization's person is nobody to a space's batch, as with a single add.
    expect(text).not.toContain(tp.status.other_tenant)
    expect(text).toContain(tp.status.invalid)
    // A check writes nothing.
    expect(rows()).toHaveLength(1)
    expect(sides()?.textContent ?? '').toBe('')
    expect(m!.requests.filter((r) => r.url.endsWith('/members/batch')).map((r) => JSON.parse(r.body!).dryRun)).toEqual([
      true,
    ])
    await click(adderButton(tp.csv.apply(1)))
    await settle(() => adder()!.textContent!.includes(tp.statusDone.invited), 'applied')
    await click(adderButton(tp.done))
    await showInvited()
    await settle(() => invitedRows().length === 1, 'the invitation')
    expect(m!.requests.filter((r) => r.url.endsWith('/members/batch')).map((r) => JSON.parse(r.body!).dryRun)).toEqual([
      true,
      false,
    ])
  })

  it('changes a role; removes a member after asking', async () => {
    await openAsOwner('editor')
    const roleOfTang = t.fmt.labeled('名 tang', t.members.role)
    expect(roleMenu(roleOfTang)!.textContent).toBe(t.roles.editor)
    await pickRole(roleOfTang, t.roles.viewer)
    await settle(() => sentToServer().some((r) => r.startsWith('PATCH')), 'the role request')
    const patch = m!.requests.find((r) => r.method === 'PATCH')!
    expect(patch.url).toMatch(/\/members\/[^/]+$/)
    expect(JSON.parse(patch.body!)).toEqual({ role: 'viewer' })
    await settle(() => roleMenu(roleOfTang)?.textContent === t.roles.viewer, 'the new role shown')

    await rowAction('名 tang', t.members.remove)
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    expect(document.querySelector('[role="alertdialog"]')!.textContent).toContain(t.members.removeHelp('名 tang'))
    await click(
      [...document.querySelectorAll('[role="alertdialog"] button')].find(
        (b) => b.textContent === t.members.removeConfirm,
      ),
    )
    await settle(() => rows().length === 1, 'removed')
    expect(sentToServer().some((r) => r.startsWith('DELETE'))).toBe(true)
  })

  it('will not leave the space without an owner: the refusal is explained', async () => {
    await openAsOwner()
    m!.fx.fail('PATCH', '/api/spaces/:space/members/:user', 409, { code: 'last_owner' }, { times: 1 })
    await pickRole(t.fmt.labeled(MOCK_ADMIN.name, t.members.role), t.roles.editor)
    await confirmDemotion()
    await settle(() => panelText().includes(t.members.errors.lastOwner), 'last owner')
    // Still the owner: the list was not changed.
    await settle(
      () => roleMenu(t.fmt.labeled(MOCK_ADMIN.name, t.members.role))?.textContent === t.roles.owner,
      'back to owner',
    )
  })

  it('asks before an owner gives up their own ownership, and does nothing if they change their mind', async () => {
    await openAsOwner('editor')
    await pickRole(t.fmt.labeled('名 tang', t.members.role), t.roles.owner)
    await settle(() => sentToServer().some((r) => r.startsWith('PATCH')), 'a second owner')
    const before = sentToServer().filter((r) => r.startsWith('PATCH')).length
    const mine = t.fmt.labeled(MOCK_ADMIN.name, t.members.role)
    await pickRole(mine, t.roles.editor)
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    expect(document.querySelector('[role="alertdialog"]')!.textContent).toContain(t.members.demoteTitle)
    // Nothing has been sent yet; saying no keeps the role.
    expect(sentToServer().filter((r) => r.startsWith('PATCH'))).toHaveLength(before)
    await click(
      [...document.querySelectorAll('[role="alertdialog"] button')].find((b) => b.textContent === t.members.cancel),
    )
    await settle(() => document.querySelector('[role="alertdialog"]') === null, 'the question gone')
    expect(roleMenu(mine)!.textContent).toBe(t.roles.owner)
    expect(sentToServer().filter((r) => r.startsWith('PATCH'))).toHaveLength(before)
    // Saying yes changes it.
    await pickRole(mine, t.roles.editor)
    await confirmDemotion()
    // An editor no longer changes members: the list is read-only now.
    await settle(() => panelText().includes(t.members.noManage), 'the new role')
    expect(sentToServer().filter((r) => r.startsWith('PATCH'))).toHaveLength(before + 1)
  })

  it("does not ask when someone else's role is changed", async () => {
    await openAsOwner('editor')
    await pickRole(t.fmt.labeled('名 tang', t.members.role), t.roles.viewer)
    await settle(() => sentToServer().some((r) => r.startsWith('PATCH')), 'the role request')
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()
  })

  it('a personal space is not shared: one line says so, and there is no form to add anyone', async () => {
    m = await mount(routes, { signIn: true, fixtures: { mode: 'accounts' }, entries: ['/settings/members'] })
    await settle(() => panelText().includes(t.members.personalNote), 'the note')
    expect(button(tp.add)).toBeUndefined()
    expect(button(tbl.members.invite)).toBeUndefined()
    // And there is no leaving it either.
    expect(button(onButton(t.members.leave))).toBeUndefined()
  })
})

// An owner of 'Team' with two addresses invited: one waits, one has ended.
async function openWithAddresses() {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      const space = (fx.call('POST', '/api/spaces', { name: 'Team' }).body as { id: string }).id
      inviteTo(fx.data, space, 'sam@example.org')
      inviteTo(fx.data, space, 'old@example.org', 'viewer', { at: '2026-11-01T09:00:00Z', days: -3 })
      localStorage.setItem('pb.space', space)
      return ['/settings/members']
    },
  })
  await settle(() => rows().length > 0, 'the members')
}

describe('the members section: invited addresses', () => {
  it('has no switch while nobody is invited', async () => {
    await openAsOwner()
    expect(sides()).toBeNull()
    expect(invitedRows()).toHaveLength(0)
  })

  it('switches between the members and the invited, each counted', async () => {
    await openWithAddresses()
    expect(side('members')!.textContent).toBe(tbl.members.side(1))
    expect(side('invited')!.textContent).toBe(tbl.members.sideInvited(2))
    expect(side('members')!.getAttribute('aria-checked')).toBe('true')
    expect(invitedRows()).toHaveLength(0)
    await showInvited()
    expect(rows()).toHaveLength(0)
    expect(invitedRows()).toHaveLength(2)
    expect(invitedRows()[0]).toContain('sam@example.org')
    expect(invitedRows()[0]).toContain(tbl.members.invited)
    expect(invitedRows()[0]).toContain(t.roles.editor)
    expect(invitedRows()[1]).toContain(tbl.members.ended)
  })

  it('offers an address to send again and withdraw, and nobody to block', async () => {
    await openWithAddresses()
    await showInvited()
    await click(button(t.fmt.labeled(tp.list.more, 'sam@example.org')))
    await settle(() => document.querySelector('[role="menuitem"]') !== null, 'the menu')
    expect([...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent?.trim())).toEqual([
      tps.people.resend,
      tbl.members.withdraw,
    ])
    await click([...document.querySelectorAll('[role="menuitem"]')][0])
    await settle(() => sentToServer().some((r) => r.endsWith('/resend')), 'sent again')
    expect(sentToServer().at(-1)).toMatch(/^POST \/api\/spaces\/[^/]+\/invited\/[^/]+\/resend$/)
  })

  it('withdraws an address after asking, and the switch goes with the last one', async () => {
    await openWithAddresses()
    await showInvited()
    for (const email of ['sam@example.org', 'old@example.org']) {
      await rowAction(email, tbl.members.withdraw)
      await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
      expect(document.querySelector('[role="alertdialog"]')!.textContent).toContain(tbl.members.withdrawTitle(email))
      await click(
        [...document.querySelectorAll('[role="alertdialog"] button')].find(
          (b) => b.textContent === tbl.members.withdrawConfirm,
        ),
      )
      await settle(() => !panelText().includes(email) && !document.querySelector('[role="alertdialog"]'), 'withdrawn')
    }
    expect(sentToServer().filter((r) => /^DELETE .*\/invited\/[^/]+$/.test(r))).toHaveLength(2)
    await settle(() => sides() === null, 'no switch')
    expect(rows()).toHaveLength(1)
  })
})

const openAdder = async () => {
  await click(button(tbl.members.invite))
  await settle(() => adder() !== null, 'the add dialog')
}
const search = () => adder()!.querySelector<HTMLInputElement>('#add-people-search')!
const candidates = () => [...adder()!.querySelectorAll('ul li label')]
const asked = () => m!.requests.filter((r) => /\/people\?q=/.test(r.url))
const roleField = () => adder()!.querySelector('#add-people-role')!
const choices = () => [...document.querySelectorAll('[role="menuitemradio"]')]

describe('the members section: inviting an address', () => {
  it('offers a whole address at once, and asks the server nothing about it', async () => {
    await openAsOwner()
    await openAdder()
    // An address that a person holds is offered like any other.
    await type(search(), 'sam@example.org')
    expect(candidates()).toHaveLength(1)
    expect(candidates()[0].textContent).toContain('sam@example.org')
    expect(candidates()[0].textContent).toContain(tbl.members.inviteThis)
    await new Promise((r) => setTimeout(r, 900))
    expect(asked()).toHaveLength(0)
    await click(candidates()[0].querySelector('input'))
    expect(adder()!.textContent).toContain(tbl.members.noteMail)
    await click(adderButton(tbl.members.inviteSelected(1)))
    await settle(() => adder() === null, 'the dialog closed')
    const sent = m!.requests.find((r) => r.method === 'POST' && r.url.endsWith('/members/batch'))!
    expect(JSON.parse(sent.body!)).toEqual({ rows: [{ user: 'sam@example.org', role: 'editor' }], dryRun: false })
    await showInvited()
    expect(invitedRows()[0]).toContain('sam@example.org')
  })

  it('takes several pasted addresses, each a choice of its own', async () => {
    await openAsOwner()
    await openAdder()
    await type(search(), 'a@example.org, B@example.org；c@example.org a@example.org')
    expect(candidates().map((c) => c.querySelector('[title]')?.getAttribute('title'))).toEqual([
      'a@example.org',
      'B@example.org',
      'c@example.org',
    ])
  })

  it('cannot make an address an owner, and says when they can be', async () => {
    await openAsOwner()
    await openAdder()
    await type(search(), 'sam@example.org')
    await chooseRole(roleField(), t.roles.owner)
    expect(adder()!.textContent).not.toContain(tbl.members.ownerLater)
    await click(candidates()[0].querySelector('input'))
    expect(roleField().textContent).not.toBe(t.roles.owner)
    expect(adder()!.textContent).toContain(tbl.members.ownerLater)
    await click(roleField())
    await settle(() => choices().length > 0, 'the roles')
    const owner = choices().find((c) => c.textContent?.startsWith(t.roles.owner))!
    expect(owner.getAttribute('aria-disabled')).toBe('true')
  })

  it('marks an address that waits already', async () => {
    await openWithAddresses()
    await openAdder()
    await type(search(), 'sam@example.org')
    expect(candidates()[0].querySelector('input')!.disabled).toBe(true)
    // One that has ended can be invited again.
    await type(search(), 'old@example.org')
    expect(candidates()[0].querySelector('input')!.disabled).toBe(false)
  })

  it('says in the file check that owners cannot be invited by address', async () => {
    await openAsOwner()
    await openAdder()
    await click([...adder()!.querySelectorAll('[role="tab"]')].find((b) => b.textContent === tp.tabCsv))
    await type(adder()!.querySelector<HTMLTextAreaElement>('textarea')!, 'user,role\nsam@example.org,owner')
    await click(adderButton(tp.csv.check))
    await settle(() => adder()!.textContent!.includes(tp.status.forbidden), 'the check')
    expect(adder()!.textContent).toContain(tbl.members.ownerLater)
  })
})

describe('the members section: reporting', () => {
  it('offers every row but one’s own a report, sent from this space', async () => {
    await openAs('viewer')
    const other = rows().find((r) => !r.includes(MOCK_ADMIN.name))!
    expect(other).toBeTruthy()
    const menu = [...dialog()!.querySelectorAll('[data-slot="members-list"] li')].find(
      (li) => li.textContent === other,
    )!
    await pickFromMenu(menu, tmo.report.person)
    await settle(() => document.querySelector('[data-slot="report-dialog"]') !== null, 'the dialog')
    expect(document.querySelector('[data-slot="report-dialog"]')!.textContent).toContain(tmo.report.title.person)
  })
})

describe('the members section: without the members permission', () => {
  it('a viewer sees who is in the space, cannot change anyone, and may leave', async () => {
    await openAs('viewer')
    expect(dialog()!.querySelector('[data-slot="role-menu"]')).toBeNull()
    expect(button(tp.add)).toBeUndefined()
    expect(button(tbl.members.invite)).toBeUndefined()
    expect(panelText()).toContain(t.members.noManage)
    expect(panelText()).toContain(t.roles.viewer)
    expect(panelText()).toContain(t.roles.owner)
    // Nobody to remove: the viewer's own row only leaves; the other row only reports.
    expect(dialog()!.querySelectorAll('[data-slot="members-list"] li button')).toHaveLength(2)
    await rowAction(MOCK_ADMIN.name, t.members.leave)
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    await click(
      [...document.querySelectorAll('[role="alertdialog"] button')].find(
        (b) => b.textContent === t.members.leaveConfirm,
      ),
    )
    await settle(() => sentToServer().some((r) => r.startsWith('DELETE')), 'leaving')
    expect(sentToServer()[0]).toMatch(/^DELETE \/api\/spaces\/[^/]+\/members\/[^/]+$/)
    // The space is gone from the list, so the settings are about another one now.
    await settle(() => panelText().includes(t.members.personalNote), 'moved on to the personal space')
  })

  it('an editor is in the same place: the people, and no way to change them', async () => {
    await openAs('editor')
    expect(dialog()!.querySelector('[data-slot="role-menu"]')).toBeNull()
    expect(panelText()).toContain(t.members.noManage)
  })
})

describe('a space that an administrator switched off', () => {
  it('cannot show its members, but a member may still leave it', async () => {
    let space = ''
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        const shared = shareSpace(fx, 'viewer', '停用的')
        shared.data.info.disabled = true
        space = shared.space
        localStorage.setItem('pb.space', space)
        return ['/settings/members']
      },
    })
    await settle(() => panelText().includes(t.members.disabledLeaveHelp), 'the notice')
    expect(rows()).toHaveLength(0)
    await click(button(onButton(t.members.leave)))
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    await click(
      [...document.querySelectorAll('[role="alertdialog"] button')].find(
        (b) => b.textContent === t.members.leaveConfirm,
      ),
    )
    await settle(() => sentToServer().some((r) => r.startsWith('DELETE')), 'leaving')
    expect(sentToServer()[0]).toMatch(/^DELETE \/api\/spaces\/[^/]+\/members\/[^/]+$/)
    // It is gone from the list: the settings are about another space now.
    await settle(() => panelText().includes(t.members.personalNote), 'moved on to the personal space')
  })
})

describe('single-user mode', () => {
  it('has no members section, and the address goes to the preferences', async () => {
    m = await mount(routes, { fixtures: { mode: 'single' }, entries: ['/settings/members'] })
    await settle(() => dialog() !== null && [...dialog()!.querySelectorAll('nav a')].length > 0, 'dialog')
    expect([...dialog()!.querySelectorAll('nav a')].map((a) => a.textContent)).not.toContain(
      t.settingsUi.sections.members,
    )
    await settle(
      () => document.querySelector('[data-testid="location"]')?.textContent === '/settings/preferences',
      'redirected',
    )
  })
})
