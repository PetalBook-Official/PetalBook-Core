// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { t } from '@/i18n'
import { tbl } from '@/i18n/blocking'
import { tg } from '@/i18n/groups'
import { tr } from '@/i18n/roles'
import type { FixtureServer } from '@/api/fixtures/server'
import { addGroup, addPerson } from '@/api/fixtures/data/scenes'
import { click, installDomShims, mount, pickRole, roleMenu, settle, type FxMounted } from '@/testing/harness'
import { addRole } from '@/testing/adminScene'
import SettingsRoute from './SettingsRoute'

// The role of a member and of a group of a space: the built-in roles, then the organization's space roles; a role the
// caller may not give is listed and disabled; a member whose role is a custom one shows its name; a refusal for giving
// more than one holds says so.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const TENANT = '01TNACMEXX'
const routes = (
  <Routes>
    <Route path="/settings/:section?" element={<SettingsRoute />} />
  </Routes>
)
const dialog = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')!
const ids = { space: '', moderator: '', manager: '', tang: '', team: '' }

// The signed-in person owns 'Team' of an organization that has two space roles: 'Moderator' (read, edit, members) and
// 'Site keeper' (all four). `perms` is what they hold in the space; `delay` holds requests back.
async function openAsOwner(
  perms?: ('read' | 'write' | 'members' | 'manage')[],
  scene?: (fx: FixtureServer) => void,
  delay?: (method: string, url: string) => number,
) {
  m = await mount(routes, {
    signIn: true,
    delay,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      const space = (fx.call('POST', '/api/spaces', { name: 'Team' }).body as { id: string }).id
      ids.space = space
      const data = fx.data.spaces.find((s) => s.info.id === space)!
      data.tenant = TENANT
      if (perms) data.info.permissions = perms
      ids.moderator = addRole(fx.data, TENANT, {
        name: 'Moderator',
        scope: 'space',
        keys: ['space.read', 'space.write', 'space.members.manage'],
      }).id
      ids.manager = addRole(fx.data, TENANT, {
        name: 'Site keeper',
        scope: 'space',
        keys: ['space.read', 'space.write', 'space.members.manage', 'space.manage'],
      }).id
      const tang = addPerson(fx.data, 'tang')
      ids.tang = tang.id
      fx.data.area.members[space] = [
        { userId: fx.data.auth.users[0].id, role: 'owner' },
        { userId: tang.id, role: ids.moderator },
      ]
      ids.team = addGroup(fx.data, 'Engineering', [tang.id]).id
      fx.data.area.spaceGroups[space] = [{ groupId: ids.team, role: ids.manager }]
      scene?.(fx)
      localStorage.setItem('pb.space', space)
      return ['/settings/members']
    },
  })
  await settle(
    () => (dialog() && roleMenu('', dialog())) !== undefined || dialog()?.textContent?.includes('名 tang') === true,
    'the members',
  )
}
const TANG = t.fmt.labeled('名 tang', t.members.role)
const tangRole = () => roleMenu(TANG)!
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
const names = () => items().map((i) => i.textContent)
// Opens the roles of tang; they are read again each time the list is drawn, so it waits for the last of them.
async function openRoles(last = 'Site keeper') {
  await click(tangRole())
  await settle(() => names().some((n) => n?.startsWith(last)), 'the roles')
}
const rolesRead = () =>
  settle(() => m!.requests.some((r) => r.url === `/api/spaces/${ids.space}/roles`), 'the roles read')
const sent = () =>
  m!.requests.filter((r) => r.method !== 'GET' && r.url !== '/api/login').map((r) => `${r.method} ${r.url}`)

describe("a space's role picker", () => {
  it("lists the built-in roles, then the organization's, and names a member's custom role", async () => {
    await openAsOwner()
    await openRoles()
    expect(names()).toEqual([t.roles.owner, t.roles.editor, t.roles.viewer, 'Moderator', 'Site keeper'])
    // The member's role is the custom one, by its name; so is the group's.
    expect(tangRole().textContent).toBe('Moderator')
    expect(roleMenu(t.fmt.labeled('Engineering', tg.space.role))!.textContent).toBe('Site keeper')
    expect(m!.requests.some((r) => r.url === `/api/spaces/${ids.space}/roles`)).toBe(true)
  })

  it("shows a member's custom role by its name while the roles are still being read", async () => {
    // The members and the roles are two reads. Until the roles arrive the list has the built-in ones, and the role the
    // member holds is shown by the name the members list gives it.
    await openAsOwner(undefined, undefined, (_, url) => (url === `/api/spaces/${ids.space}/roles` ? Infinity : 0))
    expect(tangRole().textContent).toBe('Moderator')
    await openRoles(t.roles.viewer)
    expect(names()).toEqual([t.roles.owner, t.roles.editor, t.roles.viewer])
  })

  it('lists a role the caller may not give disabled, with the reason', async () => {
    await openAsOwner(['read', 'write', 'members'])
    await openRoles()
    const byText = (name: string) => items().find((o) => o.textContent?.startsWith(name))!
    const off = (name: string) => byText(name).getAttribute('aria-disabled') === 'true'
    expect(off(t.roles.owner)).toBe(true)
    expect(off('Site keeper')).toBe(true)
    expect(byText('Site keeper').textContent).toContain(tr.space.notAssignable)
    expect(off('Moderator')).toBe(false)
    expect(off(t.roles.editor)).toBe(false)
  })

  it("changes a member's role to a custom one by its id", async () => {
    await openAsOwner()
    await rolesRead()
    await pickRole(TANG, 'Site keeper')
    await settle(() => sent().some((s) => s.startsWith('PATCH')), 'the change')
    const patch = m!.requests.find((r) => r.method === 'PATCH')!
    expect(JSON.parse(patch.body!)).toEqual({ role: ids.manager })
    await settle(() => tangRole().textContent === 'Site keeper', 'shown by its name')
  })

  it('offers the same roles when adding people, the ones that may not be given disabled', async () => {
    await openAsOwner(['read', 'write', 'members'])
    await rolesRead()
    const add = [...dialog().querySelectorAll('button')].find((b) => b.textContent?.trim() === tbl.members.invite)!
    await click(add)
    await settle(() => document.querySelector('#add-people-role') !== null, 'the add dialog')
    const role = document.querySelector<HTMLElement>('#add-people-role')!
    // It starts on the editor.
    expect(role.textContent).toBe(t.roles.editor)
    await click(role)
    const items = () => [...document.querySelectorAll('[role="menuitemradio"]')]
    const keeper = () => items().find((o) => o.textContent?.startsWith('Site keeper'))
    await settle(() => !!keeper(), 'the roles in the dialog')
    expect(keeper()!.getAttribute('aria-disabled')).toBe('true')
    expect(keeper()!.textContent).toContain(tr.space.notAssignable)
  })

  it('says what a refusal for giving more than one holds means, without the origin notice', async () => {
    await openAsOwner()
    await rolesRead()
    m!.fx.fail('PATCH', `/api/spaces/${ids.space}/members/${ids.tang}`, 403, {
      code: 'forbidden',
      reason: 'outranked',
      message: 'cannot give more than you hold',
    })
    await pickRole(TANG, t.roles.viewer)
    await settle(() => dialog().textContent!.includes(tr.space.outranked), 'the message')
    expect(document.body.textContent).not.toContain('--allow-origin')
    m!.fx.fail('PATCH', `/api/spaces/${ids.space}/members/${ids.tang}`, 403, { code: 'takeover_required' })
    await pickRole(TANG, t.roles.editor)
    await settle(() => dialog().textContent!.includes(tr.space.takeover), 'the takeover message')
  })

  it("shows a member who may not read the list the custom role's name, which the members list says", async () => {
    await openAsOwner(['read'], (fx) => {
      fx.data.area.members[ids.space] = [
        { userId: fx.data.auth.users[0].id, role: 'viewer' },
        { userId: ids.tang, role: ids.moderator },
      ]
    })
    expect(dialog().querySelector('[data-slot="role-menu"]')).toBeNull()
    expect(m!.requests.some((r) => r.url === `/api/spaces/${ids.space}/roles`)).toBe(false)
    expect(dialog().textContent).toContain('Moderator')
    expect(dialog().textContent).not.toContain(tr.space.custom)
  })

  it('says "Custom role" for an id that no role has any more, and not what it would give', async () => {
    await openAsOwner(['read'], (fx) => {
      fx.data.area.members[ids.space] = [
        { userId: fx.data.auth.users[0].id, role: 'viewer' },
        { userId: ids.tang, role: '01JRGONE' },
      ]
    })
    expect(dialog().textContent).toContain(tr.space.unknown)
    expect(dialog().textContent).not.toContain(`${tr.space.custom} (`)
  })
})
