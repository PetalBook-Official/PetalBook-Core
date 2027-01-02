// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { t } from '@/i18n'
import { tg } from '@/i18n/groups'
import { tp } from '@/i18n/people'
import { click, installDomShims, mount, settle, type, type FxMounted, openHelp } from '@/testing/harness'
import { addGroup, addPerson } from '@/testing/adminScene'
import SettingsRoute from './SettingsRoute'

// The groups one administers, under Organizations in the settings: a person who administers a group changes its people and sees its spaces.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const ta = tg.admin
const tm = tg.mine
const routes = (
  <Routes>
    <Route path="/settings/:section?" element={<SettingsRoute />} />
  </Routes>
)
const text = () => document.body.textContent ?? ''
const button = (label: string, within: ParentNode = document) =>
  [...within.querySelectorAll<HTMLElement>('button')].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
  )
const people = () => [
  ...document.querySelectorAll<HTMLElement>('section[aria-labelledby="my-group-people-heading"] ul li'),
]
const personRow = (name: string) => people().find((li) => li.textContent?.includes(name))!
const sent = () =>
  m!.requests.filter((r) => r.method !== 'GET' && r.url !== '/api/login').map((r) => `${r.method} ${r.url}`)

// The signed-in person (the first account) is in the group and administers it, with two others.
function scene(extra: Partial<Parameters<typeof addGroup>[3]> = {}, appoint = false) {
  return (d: FixtureData) => {
    const me = d.auth.users[0]
    const tang = addPerson(d, 'tang')
    const wu = addPerson(d, 'wu')
    addPerson(d, 'extra')
    addGroup(d, 'Product', 'local', {
      members: [me.id, tang.id, wu.id],
      adminIds: [me.id],
      spaceRefs: [{ id: '01FSHARE1', name: 'Handbook', role: 'editor', permissions: ['read', 'write'] }],
      ...extra,
    })
    if (appoint) d.admin.settings.find((s) => s.key === 'groups.adminsAppoint')!.site.value = true
  }
}

async function open(data: (d: FixtureData) => void) {
  m = await mount(routes, { signIn: true, fixtures: { mode: 'accounts', data }, entries: ['/settings/organizations'] })
  await settle(() => text().includes(tm.title) && people().length > 0, 'the groups section')
}

const menuItem = (label: string) =>
  [...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent?.trim() === label)
async function menuOf(name: string) {
  await click(button(t.fmt.labeled(tp.list.more, name), personRow(name)))
  await settle(() => document.querySelector('[role="menuitem"]') !== null, 'the menu')
}

describe('the groups a person administers', () => {
  it('is offered only to a person who administers one, with the group, its people and its spaces', async () => {
    await open(scene())
    expect(text()).toContain('Product')
    expect(people()).toHaveLength(3)
    expect(personRow('名 tang').textContent).not.toContain(ta.adminBadge)
    // They are marked, and the group's spaces are listed, read only.
    expect(people().filter((li) => li.textContent?.includes(ta.adminBadge))).toHaveLength(1)
    expect(text()).toContain('Handbook')
    // Why nothing here can be changed is in the "?" of the spaces.
    expect(await openHelp(document.getElementById('my-group-spaces-heading')!.parentElement!)).toContain(
      tm.readOnlySpaces,
    )
    expect(text()).toContain(tm.appointOff)
    expect(button(tp.add)).toBeDefined()
  })

  it('has no such section for a person who administers nothing', async () => {
    m = await mount(routes, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          const me = d.auth.users[0]
          addGroup(d, 'Product', 'local', { members: [me.id] })
        },
      },
      entries: ['/settings/organizations'],
    })
    await settle(() => document.querySelector('nav') !== null, 'the settings')
    expect(text()).not.toContain(tm.title)
  })

  it('adds people by picking them, and takes one out', async () => {
    await open(scene())
    // The picker searches the people of the group's organization.
    const fx = m!.fx
    const extra = fx.data.auth.users.find((u) => u.username === 'extra')!
    fx.reply('GET', '/api/people', { people: [{ id: extra.id, username: extra.username, name: extra.name }] })
    await click(button(tp.add))
    await settle(() => document.querySelectorAll('[role="dialog"]').length === 2, 'the add dialog')
    const dialog = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1)!
    await type(dialog().querySelector<HTMLInputElement>('#add-people-search')!, 'extra')
    const boxes = () => [...dialog().querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
    await settle(() => boxes().length === 1, 'the match')
    await click(boxes()[0])
    await click(button(tp.addSelected(1), dialog()))
    await settle(() => people().some((li) => li.textContent?.includes('名 extra')), 'extra is in')
    // One call, to the group's own route (not the administrators').
    expect(sent().filter((r) => r.startsWith('POST'))).toHaveLength(1)
    expect(sent().at(-1)).toMatch(/^POST \/api\/groups\/[^/]+\/members$/)
    await menuOf('名 tang')
    await click(menuItem(ta.removePerson))
    await settle(() => !people().some((li) => li.textContent?.includes('名 tang')), 'tang is out')
    expect(sent().at(-1)).toMatch(/^DELETE \/api\/groups\/[^/]+\/members\/.+$/)
  })

  it('appoints only when the organization lets administrators, and may always step down', async () => {
    await open(scene())
    // Off: another person's menu has nothing about administrators; their own offers stepping down.
    await menuOf('名 tang')
    expect(menuItem(ta.makeAdmin)).toBeUndefined()
    expect(menuItem(ta.removePerson)).toBeDefined()
    await m!.unmount()
    m = undefined

    await open(scene({}, true))
    expect(text()).not.toContain(tm.appointOff)
    await menuOf('名 tang')
    await click(menuItem(ta.makeAdmin))
    await settle(() => personRow('名 tang').textContent!.includes(ta.adminBadge), 'tang is an administrator')
    expect(m!.requests.find((r) => r.method === 'PATCH')!.body).toBe(JSON.stringify({ admin: true }))
  })

  it("shows a synced group's people and its spaces, with no way to add or remove anyone", async () => {
    await open(scene({ source: 'synced' }))
    expect(text()).toContain(tm.syncedNote)
    expect(button(tp.add)).toBeUndefined()
    // Nothing is left to do to another person: no menu.
    expect(button(t.fmt.labeled(tp.list.more, '名 tang'), personRow('名 tang'))).toBeUndefined()
  })

  it('says why a refusal was one', async () => {
    await open(scene())
    m!.fx.fail('DELETE', '/api/groups/:id/members/:user', 403, { code: 'group_restricted' })
    await menuOf('名 tang')
    await click(menuItem(ta.removePerson))
    await settle(() => text().includes(ta.errors.restricted), 'the refusal')
  })
})

describe('a person in a hundred groups with long names', () => {
  const name = (i: number) =>
    `The working group for very long names, number ${String(i).padStart(3, '0')}, of all teams`
  const hundred = (d: FixtureData) => {
    const me = d.auth.users[0]
    for (let i = 1; i <= 100; i++) addGroup(d, name(i), 'local', { members: [me.id], adminIds: i <= 12 ? [me.id] : [] })
  }

  it('shows how many on the profile and all of them, searchable, in a dialog', async () => {
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts', data: hundred },
      entries: ['/settings/profile'],
    })
    await settle(() => document.querySelector('button[data-slot="my-groups"]') !== null, 'the groups')
    const rows = () => document.querySelectorAll('[data-slot="all-groups"] li')
    expect(rows()).toHaveLength(0)
    const total = m.fx.data.admin.groups.filter((g) => g.members.includes(m!.fx.data.auth.users[0].id)).length
    const press = document.querySelector('button[data-slot="my-groups"]')!
    expect(press.textContent).toBe(String(total))
    await click(press)
    await settle(() => rows().length === total, 'all of them')
    await type(document.querySelector<HTMLInputElement>('[data-slot="all-groups"] input')!, 'number 042')
    expect([...rows()].map((li) => li.querySelector('[title]')!.getAttribute('title'))).toEqual([name(42)])
  })

  it('searches the groups one administers on the Organizations page, from ten on', async () => {
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts', data: hundred },
      entries: ['/settings/organizations'],
    })
    await settle(() => document.querySelector('#my-group-pick') !== null, 'the choice')
    const options = () => document.querySelectorAll('#my-group-pick option')
    expect(options().length).toBeGreaterThanOrEqual(12)
    await type(document.querySelector<HTMLInputElement>(`input[aria-label="${tg.account.search}"]`)!, 'number 007')
    // The one asked for, and the one picked, which stays.
    expect(options()).toHaveLength(2)
  })
})
