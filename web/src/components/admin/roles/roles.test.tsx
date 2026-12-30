// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes, useNavigate } from 'react-router'
import { reverifyData } from '@/api/fixtures/routes/reverify'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { tr } from '@/i18n/roles'
import { tr as trv } from '@/i18n/reverify'
import { onButton } from '@/i18n/menuWords'
import registries from '@/api/generated/registries.json' with { type: 'json' }
import { SPACE_KEYS, featureLabel, grantableKeys } from '@/lib/roleKeys'
import { click, installDomShims, locationText, mount, settle, type, type FxMounted, press } from '@/testing/harness'
import { answer, question } from '@/testing/question'
import { hold } from '@/testing/reopen'
import {
  addGroup,
  addPerson,
  addRole,
  addSpace,
  addTenant,
  asTenantAdmin,
  setSite,
  tenancyOn,
} from '@/testing/adminScene'
import { AdminGate } from '../AdminGate'

// The organization's Roles page: the lists of both levels, the editor, who holds a role, deleting with a replacement, the
// roles of a person and of a group, and the step-up the writes ask for.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

function BackButton() {
  const navigate = useNavigate()
  return <button type="button" data-testid="back" onClick={() => void navigate(-1)} />
}

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const ids = { tenant: '', bob: '', ann: '', team: '', space: '', auditors: '', moderator: '', helpers: '' }
async function open(
  path = 'roles',
  more?: (d: FixtureData) => void,
  delay?: (method: string, url: string) => number | Promise<unknown>,
) {
  m = await mount(
    <SidebarProvider>
      <Routes>
        <Route path="/admin/*" element={<AdminGate />} />
      </Routes>
      <BackButton />
    </SidebarProvider>,
    {
      signIn: true,
      delay,
      fixtures: {
        mode: 'accounts',
        empty: true,
        data: (d) => {
          tenancyOn(d)
          ids.tenant = addTenant(d, 'acme', 'Acme').id
          const bob = addPerson(d, 'bob')
          const ann = addPerson(d, 'ann')
          ids.bob = bob.id
          ids.ann = ann.id
          const at = (userId: string) => ({
            userId,
            role: 'member' as const,
            via: 'invite',
            state: 'active' as const,
            emergency: false,
            joined: '2026-01-01T00:00:00Z',
          })
          d.admin.members[ids.tenant] = [at(bob.id), at(ann.id)]
          ids.team = addGroup(d, 'Team').id
          ids.auditors = addRole(d, ids.tenant, {
            name: 'Auditors',
            description: 'Reads the log',
            keys: ['tenant.audit.read', 'tenant.users.read'],
            people: [bob.id],
          }).id
          ids.moderator = addRole(d, ids.tenant, {
            name: 'Moderator',
            scope: 'space',
            keys: ['space.read', 'space.write', 'space.members.manage'],
          }).id
          const wiki = addSpace(d, 'Wiki')
          wiki.tenant = ids.tenant
          ids.space = wiki.info.id
          d.area.members[wiki.info.id] = [{ userId: ann.id, role: ids.moderator }]
          more?.(d)
        },
      },
      entries: () => [`/admin/t/${ids.tenant}/${path}`],
    },
  )
}
const text = () => document.body.textContent ?? ''
const dialogs = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')]
const top = () => dialogs().at(-1)!
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
  ) ?? null
const navLabels = () => [...document.querySelectorAll('nav a')].map((a) => a.textContent?.trim())
const row = (id: string) => document.querySelector<HTMLElement>(`[data-role="${id}"]`)
const sent = () =>
  m!.requests.filter((r) => r.method !== 'GET' && r.url !== '/api/login').map((r) => `${r.method} ${r.url}`)
const menuItem = (label: string) =>
  [...document.querySelectorAll('[role="menuitem"]')].find((i) => i.textContent?.includes(label))
const base = () => `/api/admin/tenants/${ids.tenant}/roles`
const tabs = () => [...top().querySelectorAll<HTMLElement>('[role="tab"]')]
const tab = (label: string) => tabs().find((b) => b.textContent?.trim() === label) ?? null
const tabLink = (label: string) =>
  [...document.querySelectorAll<HTMLAnchorElement>('nav[aria-label] a')].find((a) => a.textContent?.trim() === label) ??
  null
const goTab = async (label: string) => {
  await click(tabLink(label))
  await settle(() => tabLink(label)?.getAttribute('aria-current') === 'page', 'the tab')
}
const footerButtons = () =>
  [...top().querySelectorAll('[data-slot="dialog-footer"] button')].map((b) => b.textContent?.trim())
const keyBox = (key: string) => top().querySelector<HTMLInputElement>(`input[data-key="${key}"]`)

describe('the Roles page: the lists', () => {
  it('has an entry in the navigation and lists both levels, built-in roles first', async () => {
    await open()
    await settle(() => row(ids.auditors) !== null, 'the roles')
    expect(navLabels()).toContain(tc.sections.roles)
    const org = document.querySelector('[data-slot="roles-tenant"]')!
    expect([...org.querySelectorAll('[data-builtin]')].map((e) => e.getAttribute('data-builtin'))).toEqual([
      'admin',
      'member',
      'viewer',
    ])
    expect(org.querySelector('[data-builtin]')!.compareDocumentPosition(row(ids.auditors)!)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    )
    // The custom ones carry their holders.
    expect(row(ids.auditors)!.textContent).toContain('Auditors')
    expect(row(ids.auditors)!.textContent).toContain(tr.heldBy(1, 0))
    expect(row(ids.moderator)).toBeNull()
    await goTab(tr.tabs.space)
    const space = document.querySelector('[data-slot="roles-space"]')!
    expect(document.querySelector('[data-slot="roles-tenant"]')).toBeNull()
    expect([...space.querySelectorAll('[data-builtin]')].map((e) => e.getAttribute('data-builtin'))).toEqual([
      'owner',
      'editor',
      'viewer',
    ])
    expect(row(ids.moderator)!.textContent).toContain(tr.spaceHolders(1, 0, 1))
    expect(space.contains(row(ids.moderator))).toBe(true)
  })

  it('has no entry while the capability is off, and a link to the page goes to the home', async () => {
    await open('roles', (d) => setSite(d, 'features.customRoles', false))
    await settle(() => locationText() === `/admin/t/${ids.tenant}`, 'sent to the home')
    expect(navLabels()).not.toContain(tc.sections.roles)
  })

  it('has no entry for someone who may not read people, and reads only for one who may not manage roles', async () => {
    await open('roles', (d) => {
      asTenantAdmin(d)
      d.admin.scopeTenants.push(ids.tenant)
      d.admin.scopeKeys[ids.tenant] = ['tenant.settings.read', 'tenant.groups.read']
    })
    await settle(() => locationText() === `/admin/t/${ids.tenant}`, 'sent away')
    expect(navLabels()).not.toContain(tc.sections.roles)
    await m!.unmount()
    await open('roles', (d) => {
      asTenantAdmin(d)
      d.admin.scopeTenants.push(ids.tenant)
      d.admin.scopeKeys[ids.tenant] = ['tenant.settings.read', 'tenant.users.read']
    })
    await settle(() => row(ids.auditors) !== null, 'the roles')
    expect(navLabels()).toContain(tc.sections.roles)
    expect(text()).toContain(tr.readOnlyNote)
    expect(button(tr.create)).toBeNull()
    // Opening a role shows it and nothing to change.
    await click(button(t.fmt.labeled(tr.open, 'Auditors')))
    await settle(() => dialogs().length > 0, 'the dialog')
    expect(top().querySelector('button[type="submit"]')).toBeNull()
    expect(keyBox('tenant.audit.read')!.disabled).toBe(true)
  })

  it('lays out as narrow rows with the long name cut, buttons of their own size and one column of keys on a phone', async () => {
    await open('roles', (d) => addRole(d, ids.tenant, { name: 'A very long role name '.repeat(8) }))
    await settle(() => row(ids.auditors) !== null, 'the roles')
    const r = row(ids.auditors)!
    expect(r.className).toContain('flex-wrap')
    expect(r.querySelector('.truncate')).not.toBeNull()
    for (const b of document.querySelectorAll<HTMLElement>('[data-slot="roles-tenant-create"], [data-role] button'))
      expect(b.className).not.toMatch(/(^|\s)(?!pointer-coarse:)(?:[\w@-]+:)*(h|min-h|size)-(9|10|11)(\s|$)/)
    await click(button(tr.create))
    await settle(() => dialogs().length > 0, 'the editor')
    // One column below the dialog's own width, two beyond it: the container decides, not the viewport.
    const list = top().querySelector('[data-area] ul')!
    expect(list.className).toContain('grid-cols-1')
    expect(list.className).toContain('@lg/dialog:grid-cols-2')
  })
})

describe('the role editor', () => {
  it('offers the keys a custom role may hold, by area with their words, and never the administrator-only ones', async () => {
    await open()
    await settle(() => button(tr.create) !== null, 'the page')
    await click(button(tr.create))
    await settle(() => dialogs().length > 0, 'the editor')
    for (const k of ['tenant.roles.manage', 'tenant.signin.manage', 'tenant.mail.manage', 'tenant.domains.manage'])
      expect(keyBox(k)).toBeNull()
    expect(keyBox('tenant.audit.read')).not.toBeNull()
    expect(top().textContent).toContain(tr.keyText['tenant.audit.read'])
    expect(top().textContent).toContain(tr.editor.areas.people)
    expect(top().querySelectorAll('[data-area]').length).toBeGreaterThanOrEqual(5)
  })

  it('shows a key behind a capability the organization lacks disabled, with the reason', async () => {
    await open('roles', (d) => setSite(d, 'features.ownCaptcha', false))
    await settle(() => button(tr.create) !== null, 'the page')
    await click(button(tr.create))
    await settle(() => keyBox('tenant.captcha.manage') !== null, 'the checklist')
    await settle(() => keyBox('tenant.captcha.manage')!.disabled, 'the key disabled')
    expect(top().textContent).toContain(tr.editor.needs(featureLabel('features.ownCaptcha')))
    expect(keyBox('tenant.audit.read')!.disabled).toBe(false)
  })

  it('checks the name before asking, and tells what the server refuses in place', async () => {
    await open()
    await settle(() => button(tr.create) !== null, 'the page')
    await click(button(tr.create))
    await settle(() => dialogs().length > 0, 'the editor')
    const submit = () => click(top().querySelector('button[type="submit"]'))
    await submit()
    await settle(() => top().textContent!.includes(tr.editor.nameRequired), 'the name asked for')
    expect(sent()).toEqual([])
    const name = top().querySelector<HTMLInputElement>('input')!
    await type(name, 'x'.repeat(65))
    await submit()
    await settle(() => top().textContent!.includes(tr.editor.nameTooLong(64)), 'the length')
    expect(sent()).toEqual([])
    // A name the organization has, whatever the case: the server's own text, at the name.
    await type(name, 'AUDITORS')
    await submit()
    await settle(() => sent().length === 1, 'the request')
    await settle(() => top().querySelector('[id$="-error"]') !== null, 'the refusal')
    expect(top().querySelector('[id$="-error"]')!.textContent).toBe(
      (await import('@/i18n/apiErrors')).apiErrorText('role_exists', {}, '') ?? '',
    )
    // A reserved name is refused as not a role it may make.
    await type(name, 'admin')
    await submit()
    await settle(
      () => top().querySelector('[id$="-error"]')?.textContent?.includes('admin') !== true && sent().length === 2,
      'the second refusal',
    )
    expect(top().querySelector('[id$="-error"]')!.textContent).toBe(
      (await import('@/i18n/apiErrors')).apiErrorText('invalid_role', {}, '') ?? '',
    )
    expect(dialogs().length).toBe(1)
  })

  it('tells the limit and the rule that nobody gives more than they hold, in the dialog', async () => {
    await open()
    await settle(() => button(tr.create) !== null, 'the page')
    await click(button(tr.create))
    await settle(() => dialogs().length > 0, 'the editor')
    await type(top().querySelector<HTMLInputElement>('input')!, 'Fresh')
    m!.fx.fail('POST', base(), 409, { code: 'role_limit' })
    await click(top().querySelector('button[type="submit"]'))
    await settle(() => top().querySelector('[role="alert"]') !== null, 'the limit')
    expect(top().querySelector('[role="alert"]')!.textContent).not.toBe('')
    m!.fx.fail('POST', base(), 403, { code: 'forbidden', reason: 'outranked' })
    await click(top().querySelector('button[type="submit"]'))
    await settle(() => top().textContent!.includes(tr.errors.outranked), 'outranked')
  })

  it('makes an organization role with the ticked keys, and a space role with reading always on', async () => {
    await open()
    await settle(() => button(tr.create) !== null, 'the page')
    await click(button(tr.create))
    await settle(() => keyBox('tenant.groups.read') !== null, 'the editor')
    await type(top().querySelector<HTMLInputElement>('input')!, 'Group readers')
    await click(keyBox('tenant.groups.read'))
    await click(top().querySelector('button[type="submit"]'))
    await settle(() => sent().includes(`POST ${base()}`), 'the role made')
    expect(JSON.parse(m!.requests.find((r) => r.method === 'POST' && r.url === base())!.body!)).toMatchObject({
      scope: 'tenant',
      name: 'Group readers',
      keys: ['tenant.groups.read'],
    })
    await settle(() => dialogs().length === 0 && text().includes('Group readers'), 'the role listed')
    await goTab(tr.tabs.space)
    await click(button(tr.create))
    await settle(() => dialogs().length > 0, 'the space editor')
    expect(top().querySelectorAll('input[data-key]').length).toBe(4)
    expect(keyBox('space.read')!.checked).toBe(true)
    expect(keyBox('space.read')!.disabled).toBe(true)
    expect(top().textContent).toContain(tr.editor.always)
    await type(top().querySelector<HTMLInputElement>('input')!, 'Writers')
    await click(keyBox('space.write'))
    await click(top().querySelector('button[type="submit"]'))
    await settle(
      () => m!.requests.filter((r) => r.method === 'POST' && r.url === base()).length === 2,
      'the second role',
    )
    expect(JSON.parse(m!.requests.filter((r) => r.method === 'POST' && r.url === base())[1].body!)).toMatchObject({
      scope: 'space',
      keys: ['space.read', 'space.write'],
    })
  })

  it('tells, in its own words, that a space role in use is not given the management of a space', async () => {
    await open('roles?tab=space')
    await settle(() => row(ids.moderator) !== null, 'the roles')
    await click(button(t.fmt.labeled(onButton(tr.edit), 'Moderator')))
    await settle(() => dialogs().length > 0, 'the editor')
    await click(keyBox('space.manage'))
    await click(top().querySelector('button[type="submit"]'))
    await settle(() => sent().includes(`PATCH ${base()}/${ids.moderator}`), 'the change asked for')
    await settle(() => top().querySelector('[role="alert"]') !== null, 'the refusal')
    expect(top().querySelector('[role="alert"]')!.textContent).toBe(tr.errors.spaceRoleInUse)
    // The editor stays open with what was ticked.
    expect(dialogs().length).toBe(1)
    expect(keyBox('space.manage')!.checked).toBe(true)
  })

  it('changes a role and keeps what the role holds ticked', async () => {
    await open()
    await settle(() => row(ids.auditors) !== null, 'the roles')
    await click(button(t.fmt.labeled(onButton(tr.edit), 'Auditors')))
    await settle(() => dialogs().length > 0, 'the editor')
    expect(keyBox('tenant.audit.read')!.checked).toBe(true)
    expect(keyBox('tenant.users.read')!.checked).toBe(true)
    expect(keyBox('tenant.users.manage')!.checked).toBe(false)
    await click(keyBox('tenant.users.read'))
    await click(top().querySelector('button[type="submit"]'))
    await settle(() => sent().includes(`PATCH ${base()}/${ids.auditors}`), 'the role changed')
    expect(JSON.parse(m!.requests.find((r) => r.method === 'PATCH')!.body!).keys).toEqual(['tenant.audit.read'])
  })
})

describe('closing the role editor', () => {
  it('asks over changes, to a new role or an existing one, and not when nothing was entered', async () => {
    await open()
    await settle(() => row(ids.auditors) !== null, 'the roles')
    for (const trigger of [tr.create, t.fmt.labeled(onButton(tr.edit), 'Auditors')]) {
      const start = async () => {
        await click(button(trigger))
        await settle(() => dialogs().length > 0, 'the editor')
      }
      const name = () => top().querySelector<HTMLInputElement>('input')!
      await start()
      await press(name(), 'Escape')
      await settle(() => dialogs().length === 0, 'closed with nothing to lose')
      expect(question()).toBeNull()
      await start()
      await type(name(), 'Changed')
      await press(name(), 'Escape')
      await answer(tr.editor.discardEdits, 'keep')
      expect(name().value).toBe('Changed')
      await click(button(tr.editor.cancel, top()))
      await answer(tr.editor.discardEdits, 'discard')
      await settle(() => dialogs().length === 0, 'closed after the yes')
    }
  })
})

describe('closing the role editor while it saves', () => {
  it('is ignored', async () => {
    const held = hold('PATCH', /roles/)
    await open('roles', undefined, held.delay)
    await settle(() => row(ids.auditors) !== null, 'the roles')
    await click(button(t.fmt.labeled(onButton(tr.edit), 'Auditors')))
    await settle(() => dialogs().length > 0, 'the editor')
    const name = top().querySelector<HTMLInputElement>('input')!
    await type(name, 'Readers')
    await click(top().querySelector('button[type="submit"]'))
    await settle(() => top().querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled, 'on its way')
    await press(name, 'Escape')
    expect(dialogs()).toHaveLength(1)
    expect(question()).toBeNull()
    await held.release()
    await settle(() => dialogs().length === 0, 'closed once saved')
  })
})

describe('the tabs of the role editor', () => {
  const openRole = async (name: string, id: () => string, more?: (d: FixtureData) => void) => {
    await open('roles', more)
    await settle(() => row(id()) !== null, 'the roles')
    await click(button(t.fmt.labeled(onButton(tr.edit), name)))
    await settle(() => dialogs().length > 0, 'the editor')
  }

  it('has tabs for an organization role that exists, and none for a new one or a space role', async () => {
    await openRole('Auditors', () => ids.auditors)
    expect(tabs().map((b) => b.textContent?.trim())).toEqual([tr.editor.tabRole, tr.editor.tabHolders(1)])
    expect(tabs()[0].getAttribute('aria-selected')).toBe('true')
    // Each tab names its panel and the panel the tab.
    for (const b of tabs()) {
      const panel = document.getElementById(b.getAttribute('aria-controls')!)!
      expect(panel.getAttribute('role')).toBe('tabpanel')
      expect(panel.getAttribute('aria-labelledby')).toBe(b.id)
    }
    await click(button(tr.editor.cancel, top()))
    await settle(() => dialogs().length === 0, 'closed')
    await click(button(tr.create))
    await settle(() => dialogs().length > 0, 'the new role')
    expect(tabs().length).toBe(0)
    await click(button(tr.editor.cancel, top()))
    await settle(() => dialogs().length === 0, 'closed')
    await goTab(tr.tabs.space)
    await click(button(t.fmt.labeled(onButton(tr.edit), 'Moderator')))
    await settle(() => dialogs().length > 0, 'the space role')
    expect(tabs().length).toBe(0)
  })

  it('carries the number of holders in the label and follows a role taken back', async () => {
    await openRole('Auditors', () => ids.auditors)
    expect(tab(tr.editor.tabHolders(1))).not.toBeNull()
    await click(tab(tr.editor.tabHolders(1)))
    await settle(() => top().querySelector(`[data-holder="${ids.bob}"]`) !== null, 'the holders')
    await click(top().querySelector(`[data-holder="${ids.bob}"] button`))
    await settle(() => menuItem(tr.holders.remove) !== undefined, 'the menu')
    await click(menuItem(tr.holders.remove))
    await settle(() => tab(tr.editor.tabHolders(0)) !== null, 'the label following')
  })

  it('keeps what was typed on the first tab while the holders are looked at', async () => {
    await openRole('Auditors', () => ids.auditors)
    const name = () => top().querySelector<HTMLInputElement>('input[type="text"], input:not([type])')!
    await type(name(), 'Auditors and more')
    await click(keyBox('tenant.users.read'))
    await click(tab(tr.editor.tabHolders(1)))
    await settle(() => tabs()[1].getAttribute('aria-selected') === 'true', 'the holders tab')
    expect(document.getElementById(tabs()[0].getAttribute('aria-controls')!)!.hidden).toBe(true)
    await click(tab(tr.editor.tabRole))
    expect(name().value).toBe('Auditors and more')
    expect(keyBox('tenant.users.read')!.checked).toBe(false)
  })

  it('has no Delete in the footer: Cancel and Save on the role, a single Close on the holders', async () => {
    await openRole('Auditors', () => ids.auditors)
    expect(footerButtons()).toEqual([tr.editor.cancel, tr.editor.save])
    await click(tab(tr.editor.tabHolders(1)))
    await settle(() => tabs()[1].getAttribute('aria-selected') === 'true', 'the holders tab')
    expect(footerButtons()).toEqual([tr.editor.close])
    await click(button(tr.editor.close, top()))
    await settle(() => dialogs().length === 0, 'closed')
  })

  it('opens on the holders from the menu of the row, for an organization role only', async () => {
    await open()
    await settle(() => row(ids.auditors) !== null, 'the roles')
    await click(button(t.fmt.labeled(tr.more, 'Auditors')))
    await settle(() => menuItem(tr.holders.menu) !== undefined, 'the menu')
    await click(menuItem(tr.holders.menu))
    await settle(() => dialogs().length > 0, 'the editor')
    expect(tabs()[1].getAttribute('aria-selected')).toBe('true')
    await settle(() => top().querySelector('[data-slot="role-holders-section"]') !== null, 'the holders')
    await click(button(tr.editor.close, top()))
    await settle(() => dialogs().length === 0, 'closed')
    await goTab(tr.tabs.space)
    await click(button(t.fmt.labeled(tr.more, 'Moderator')))
    await settle(() => menuItem(tr.edit) !== undefined, 'the menu of the space role')
    expect(menuItem(tr.holders.menu)).toBeUndefined()
    expect(menuItem(tr.delete)).not.toBeUndefined()
    await click(menuItem(tr.edit))
    await settle(() => dialogs().length > 0, 'the editor')
    await click(button(tr.editor.cancel, top()))
    await settle(() => dialogs().length === 0, 'closed')
  })

  it('asks about deleting from the end of the role tab', async () => {
    await openRole('Auditors', () => ids.auditors)
    const section = top().querySelector('[data-slot="role-delete"]')!
    expect(section.textContent).toContain(tr.editor.deleteHelp)
    expect(top().querySelector('[data-slot="dialog-footer"]')!.contains(section)).toBe(false)
    await click(button(tr.editor.deleteRole, section))
    await settle(() => dialogs().length === 2, 'the question')
    expect(top().textContent).toContain(tr.del.title('Auditors'))
  })

  it('shows a viewer who may not manage roles neither way of deleting', async () => {
    await open('roles', (d) => {
      asTenantAdmin(d)
      d.admin.scopeTenants.push(ids.tenant)
      d.admin.scopeKeys[ids.tenant] = ['tenant.settings.read', 'tenant.users.read']
    })
    await settle(() => row(ids.auditors) !== null, 'the roles')
    expect(button(t.fmt.labeled(tr.more, 'Auditors'))).toBeNull()
    await click(button(t.fmt.labeled(tr.open, 'Auditors')))
    await settle(() => dialogs().length > 0, 'the dialog')
    expect(button(tr.editor.deleteRole, top())).toBeNull()
    expect(top().querySelector('[data-slot="role-delete"]')).toBeNull()
    expect(footerButtons()).toEqual([tr.editor.close])
    await click(tab(tr.editor.tabHolders(1)))
    await settle(() => tabs()[1].getAttribute('aria-selected') === 'true', 'the holders tab')
    expect(footerButtons()).toEqual([tr.editor.close])
  })
})

describe('who holds a role', () => {
  const holders = () => top().querySelector('[data-slot="role-holders-section"]')!
  async function openAuditors() {
    await open()
    await settle(() => row(ids.auditors) !== null, 'the roles')
    await click(button(t.fmt.labeled(onButton(tr.edit), 'Auditors')))
    await click(tab(tr.editor.tabHolders(1)))
    await settle(() => holders().querySelector('[data-holders="user"] [data-holder]') !== null, 'the holders')
  }

  it('lists the people and groups and takes a holder back', async () => {
    await openAuditors()
    expect(holders().querySelector(`[data-holder="${ids.bob}"]`)!.textContent).toContain('bob')
    expect(holders().querySelector('[data-holders="group"]')!.textContent).toContain(tr.holders.noGroups)
    await click(holders().querySelector(`[data-holder="${ids.bob}"] button`))
    await settle(() => menuItem(tr.holders.remove) !== undefined, 'the menu')
    await click(menuItem(tr.holders.remove))
    await settle(() => sent().includes(`DELETE ${base()}/${ids.auditors}/holders/user/${ids.bob}`), 'taken back')
    await settle(() => holders().querySelector(`[data-holder="${ids.bob}"]`) === null, 'gone from the list')
  })

  it('adds people found by search, and marks those who hold it already', async () => {
    await openAuditors()
    await click(button(tr.holders.add, holders().querySelector('[data-holders="user"]')!))
    await settle(() => dialogs().length === 2, 'the picker')
    const picker = () => top().querySelector('[data-slot="holder-picker"]')!
    await type(picker().querySelector<HTMLInputElement>('input[type="search"]')!, 'b')
    await settle(() => picker().querySelector('input[type="checkbox"]') !== null, 'a match')
    expect(picker().textContent).toContain(tr.holders.alreadyHolds)
    expect(picker().querySelector<HTMLInputElement>('input[type="checkbox"]')!.disabled).toBe(true)
    await type(picker().querySelector<HTMLInputElement>('input[type="search"]')!, 'ann')
    await settle(() => picker().textContent!.includes('ann') && !picker().textContent!.includes('bob'), 'ann only')
    await click(picker().querySelector('input[type="checkbox"]'))
    await click(button(tr.holders.addSelected(1), top()))
    await settle(() => sent().includes(`PUT ${base()}/${ids.auditors}/holders/user/${ids.ann}`), 'given')
    await settle(() => dialogs().length === 1, 'the picker closed')
    await settle(() => holders().querySelector(`[data-holder="${ids.ann}"]`) !== null, 'ann listed')
  })

  it('adds a group', async () => {
    await openAuditors()
    await click(button(tr.holders.add, holders().querySelector('[data-holders="group"]')!))
    await settle(() => dialogs().length === 2, 'the picker')
    await type(top().querySelector<HTMLInputElement>('input[type="search"]')!, 'tea')
    await settle(() => top().querySelector('input[type="checkbox"]') !== null, 'the group')
    await click(top().querySelector('input[type="checkbox"]'))
    await click(button(tr.holders.addSelected(1), top()))
    await settle(() => sent().includes(`PUT ${base()}/${ids.auditors}/holders/group/${ids.team}`), 'given')
  })
})

describe('deleting a role', () => {
  it('asks, with how many hold it, and deletes', async () => {
    await open()
    await settle(() => row(ids.auditors) !== null, 'the roles')
    await click(button(t.fmt.labeled(tr.more, 'Auditors')))
    await settle(() => menuItem(tr.delete) !== undefined, 'the menu')
    await click(menuItem(tr.delete))
    await settle(() => dialogs().length > 0, 'the question')
    expect(top().textContent).toContain(tr.del.title('Auditors'))
    expect(top().textContent).toContain(tr.del.help(1, 0))
    expect(top().querySelector('select')).toBeNull()
    await click(button(tr.del.confirm, top()))
    await settle(() => sent().includes(`DELETE ${base()}/${ids.auditors}`), 'deleted')
    await settle(() => row(ids.auditors) === null, 'gone')
  })

  it('needs the choice of a replacement for a space role that is held, and sends it', async () => {
    await open('roles?tab=space')
    await settle(() => row(ids.moderator) !== null, 'the roles')
    await click(button(t.fmt.labeled(tr.more, 'Moderator')))
    await settle(() => menuItem(tr.delete) !== undefined, 'the menu')
    await click(menuItem(tr.delete))
    await settle(() => dialogs().length > 0, 'the question')
    expect(top().textContent).toContain(tr.del.spaceHelp(1, 0, 1))
    const confirm = () => button(tr.del.confirm, top())!
    expect(confirm().disabled).toBe(true)
    await type(top().querySelector<HTMLSelectElement>('select')!, 'viewer')
    expect(confirm().disabled).toBe(false)
    await click(confirm())
    await settle(() => sent().includes(`DELETE ${base()}/${ids.moderator}?replaceWith=viewer`), 'deleted with it')
    // The member who held it now holds the built-in role.
    expect(m!.fx.data.area.members[ids.space][0].role).toBe('viewer')
  })

  it('asks for the replacement when the server says the role is held after all', async () => {
    await open('roles?tab=space', (d) => addRole(d, ids.tenant, { name: 'Unheld', scope: 'space' }))
    await settle(() => text().includes('Unheld'), 'the roles')
    await click(button(t.fmt.labeled(tr.more, 'Unheld')))
    await settle(() => menuItem(tr.delete) !== undefined, 'the menu')
    await click(menuItem(tr.delete))
    await settle(() => dialogs().length > 0, 'the question')
    const roleId = m!.fx.data.admin.roles[ids.tenant].find((r) => r.name === 'Unheld')!.id
    m!.fx.fail('DELETE', `${base()}/${roleId}`, 409, { code: 'role_in_use', members: 2, groups: 1, spaces: 1 })
    await click(button(tr.del.confirm, top()))
    await settle(() => top().querySelector('select') !== null, 'the choice')
    expect(top().textContent).toContain(tr.del.spaceHelp(2, 1, 1))
    expect(button(tr.del.confirm, top())!.disabled).toBe(true)
  })
})

describe('the roles of a person and of a group', () => {
  it("lists a member's roles from the members page, gives one and takes one back", async () => {
    await open('users')
    await settle(() => document.querySelector(`[data-member="${ids.bob}"]`) !== null, 'the members')
    await click(document.querySelector(`[data-member="${ids.bob}"] button[aria-label*="${tc.members.more}"]`))
    await settle(() => menuItem(tr.subject.manage) !== undefined, 'the menu')
    await click(menuItem(tr.subject.manage))
    await settle(() => top().querySelector(`[data-role="${ids.auditors}"]`) !== null, "bob's role")
    // Only the organization roles are offered to add, and not the one held.
    const select = () => top().querySelector<HTMLSelectElement>('select')
    const opener = () => document.querySelector<HTMLButtonElement>('[data-add="role"]')!
    expect(select()).toBeNull()
    expect(top().textContent).toContain(tr.subject.noneLeft)
    expect(opener().getAttribute('aria-disabled')).toBe('true')
    await click(top().querySelector(`[data-role="${ids.auditors}"] button`))
    await settle(() => menuItem(tr.subject.remove) !== undefined, 'the menu')
    await click(menuItem(tr.subject.remove))
    await settle(() => sent().includes(`DELETE ${base()}/${ids.auditors}/holders/user/${ids.bob}`), 'taken back')
    await settle(() => opener().getAttribute('aria-disabled') !== 'true', 'the role offered again')
    expect(select()).toBeNull()
    await click(opener())
    await settle(() => select() !== null, 'the dialog')
    await settle(() => document.activeElement === select(), 'focus in the field')
    await type(select()!, ids.auditors)
    // The server wants the person verified again first: the dialog waits under that one, with the choice kept.
    m!.fx.data.auth.reverify = reverifyData({ methods: ['password'] })
    await click(button(tr.subject.confirm, top()))
    const verify = () => document.querySelector<HTMLElement>('[data-testid="reverify-dialog"]')
    await settle(() => verify() !== null, 'the question')
    expect(document.querySelector<HTMLSelectElement>('[data-slot="role-grant"] select')!.value).toBe(ids.auditors)
    await type(verify()!.querySelector<HTMLInputElement>('input[type="password"]')!, 'petalbook-admin')
    await click(button(trv.passwordSubmit, verify()!))
    await settle(() => document.querySelector('[data-slot="role-grant"]') === null, 'granted, the dialog closes')
    await settle(() => document.activeElement === opener(), 'focus back on the button')
    await settle(() => sent().includes(`PUT ${base()}/${ids.auditors}/holders/user/${ids.bob}`), 'given again')
  })

  it("reads a person's roles in one request, and shows what a group gives read only", async () => {
    await open('users', (d) => {
      const g = d.admin.groups.find((x) => x.id === ids.team)!
      g.members.push(ids.bob)
      addRole(d, ids.tenant, { name: 'Team lead', keys: ['tenant.groups.manage'], groups: [g.id] })
    })
    await settle(() => document.querySelector(`[data-member="${ids.bob}"]`) !== null, 'the members')
    await click(document.querySelector(`[data-member="${ids.bob}"] button[aria-label*="${tc.members.more}"]`))
    await settle(() => menuItem(tr.subject.manage) !== undefined, 'the menu')
    await click(menuItem(tr.subject.manage))
    await settle(() => top().querySelectorAll('[data-slot="subject-roles"] [data-role]').length === 2, 'both roles')
    const row = (name: string) =>
      [...top().querySelectorAll('[data-slot="subject-roles"] [data-role]')].find((r) => r.textContent?.includes(name))!
    // Theirs can be taken back; the group's is shown with where it comes from, and is the group's to take back.
    expect(row('Auditors').querySelector('button')).not.toBeNull()
    expect(row('Auditors').querySelector('[data-via-groups]')).toBeNull()
    expect(row('Team lead').querySelector('button')).toBeNull()
    expect(row('Team lead').textContent).toContain(tr.subject.viaGroup('Team'))
    // One read of the person's roles beside the list; none of the roles is read for its holders.
    const gets = m!.requests.filter((r) => r.method === 'GET').map((r) => r.url)
    expect(gets.filter((u) => u === `${base()}?heldBy=user:${ids.bob}`).length).toBe(1)
    expect(gets.some((u) => u.startsWith(`${base()}/`))).toBe(false)
  })

  it("shows a group's roles in its dialog", async () => {
    await open('groups', (d) => {
      const g = d.admin.groups.find((x) => x.id === ids.team)!
      addRole(d, ids.tenant, { name: 'Team lead', keys: ['tenant.groups.manage'], groups: [g.id] })
    })
    await settle(() => document.querySelector(`tr[data-group="${ids.team}"]`) !== null, 'the groups')
    await click(document.querySelector(`tr[data-group="${ids.team}"] button`))
    await settle(() => top().querySelector('[data-slot="subject-roles"]') !== null, 'the roles of the group')
    await settle(() => top().querySelector('[data-slot="subject-roles"] [data-role]') !== null, 'the role')
    expect(top().querySelector('[data-slot="subject-roles"]')!.textContent).toContain('Team lead')
    // Add the other one.
    await click(top().querySelector('[data-add="role"]'))
    await settle(() => document.querySelector('[data-slot="role-grant"] select') !== null, 'the dialog')
    await type(top().querySelector<HTMLSelectElement>('[data-slot="role-grant"] select')!, ids.auditors)
    await click(button(tr.subject.confirm, top()))
    await settle(() => sent().includes(`PUT ${base()}/${ids.auditors}/holders/group/${ids.team}`), 'given')
  })
})

describe("a member of the administrator's own organization", () => {
  it('has their roles in a dialog of the members list, while roles are on', async () => {
    m = await mount(
      <SidebarProvider>
        <Routes>
          <Route path="/admin/*" element={<AdminGate />} />
        </Routes>
      </SidebarProvider>,
      {
        signIn: true,
        fixtures: {
          mode: 'accounts',
          empty: true,
          data: (d) => {
            tenancyOn(d)
            ids.tenant = addTenant(d, 'acme', 'Acme').id
            const bob = addPerson(d, 'bob')
            ids.bob = bob.id
            // The administrator's own organization is Acme: its administrator, with none of the site's keys.
            asTenantAdmin(d)
            d.auth.users[0].tenant = { id: ids.tenant, slug: 'acme', name: 'Acme' }
            d.admin.members[ids.tenant] = [
              {
                userId: bob.id,
                role: 'member',
                via: 'invite',
                state: 'active',
                emergency: false,
                joined: '2026-01-01T00:00:00Z',
              },
            ]
            d.features['features.customRoles'] = true
            ids.auditors = addRole(d, ids.tenant, {
              name: 'Auditors',
              keys: ['tenant.audit.read'],
              people: [bob.id],
            }).id
          },
        },
        entries: () => ['/admin/users/all'],
      },
    )
    await settle(() => document.querySelector(`[data-member="${ids.bob}"]`) !== null, 'bob')
    await click(
      document.querySelector(
        `[data-member="${ids.bob}"] button[aria-label="${t.fmt.labeled(onButton(tr.subject.manage), '名 bob')}"]`,
      ),
    )
    await settle(() => document.querySelector('[data-slot="subject-roles"] [data-role]') !== null, "bob's roles")
    expect(document.querySelector('[data-slot="subject-roles"]')!.textContent).toContain('Auditors')
    expect(m!.requests.some((r) => r.url === `/api/admin/tenants/${ids.tenant}/roles`)).toBe(true)
  })
})

describe('the step-up of the writes', () => {
  it('asks to verify again before a role is made, and goes on with it after', async () => {
    await open('roles', (d) => void (d.auth.reverify = reverifyData({ methods: ['password'] })))
    await settle(() => button(tr.create) !== null, 'the page')
    await click(button(tr.create))
    await settle(() => dialogs().length > 0, 'the editor')
    await type(top().querySelector<HTMLInputElement>('input')!, 'Stepped')
    await click(top().querySelector('button[type="submit"]'))
    await settle(() => document.querySelector('[data-testid="reverify-dialog"]') !== null, 'the step-up')
    expect(sent().filter((s) => s.startsWith('POST /api/admin/tenants')).length).toBe(1)
    const dlg = document.querySelector<HTMLElement>('[data-testid="reverify-dialog"]')!
    await type(dlg.querySelector<HTMLInputElement>('input[type="password"]')!, 'admin123')
    await click([...dlg.querySelectorAll('button')].find((b) => b.textContent === trv.passwordSubmit))
    await settle(
      () => text().includes('Stepped') && document.querySelector('[data-testid="reverify-dialog"]') === null,
      'made',
    )
    expect(sent().filter((s) => s === `POST ${base()}`).length).toBe(2)
  })
})

describe('the plain-language Roles page', () => {
  it('opens with a short introduction and two tabs, the tab kept in the address', async () => {
    await open()
    await settle(() => row(ids.auditors) !== null, 'the roles')
    expect(text()).toContain(tr.intro)
    const labels = [...document.querySelectorAll('nav[aria-label] a')].map((a) => a.textContent?.trim())
    expect(labels).toContain(tr.tabs.org)
    expect(labels).toContain(tr.tabs.space)
    expect(tabLink(tr.tabs.org)!.getAttribute('aria-current')).toBe('page')
    expect(text()).toContain(tr.tabHelp.tenant)
    expect(text()).not.toContain(tr.tabHelp.space)
    await goTab(tr.tabs.space)
    expect(locationText()).toContain('tab=space')
    expect(text()).toContain(tr.tabHelp.space)
    expect(text()).not.toContain(tr.tabHelp.tenant)
    await m!.unmount()
    await open('roles?tab=space')
    await settle(() => row(ids.moderator) !== null, 'the space tab on load')
    expect(tabLink(tr.tabs.space)!.getAttribute('aria-current')).toBe('page')
  })

  it('shows each built-in role with a description and no permission count as its text', async () => {
    await open()
    await settle(() => row(ids.auditors) !== null, 'the roles')
    const admin = document.querySelector<HTMLElement>('[data-builtin="admin"]')!
    expect(admin.textContent).toContain(t.roles.admin)
    expect(admin.textContent).toContain(tr.builtInDesc.tenant.admin)
    expect(admin.textContent).not.toMatch(/\d+ (项权限|permissions?)/)
    expect(document.querySelector('[data-builtin="viewer"]')!.textContent).toContain(tr.builtInDesc.tenant.viewer)
    await goTab(tr.tabs.space)
    const owner = document.querySelector<HTMLElement>('[data-builtin="owner"]')!
    expect(owner.textContent).toContain(tr.builtInDesc.space.owner)
  })

  it('opens a built-in role to its permissions by area, in plain words', async () => {
    await open()
    await settle(() => row(ids.auditors) !== null, 'the roles')
    await click(document.querySelector('[data-builtin="member"] button'))
    await settle(() => dialogs().length > 0, 'the built-in role')
    expect(top().textContent).toContain(tr.builtInDesc.tenant.member)
    expect(top().textContent).toContain(tr.editor.areas.spaces)
    expect(top().textContent).toContain(tr.keyLabel['tenant.spaces.create'])
    expect(top().querySelector('[data-area="spaces"]')).not.toBeNull()
    expect(top().querySelector('input')).toBeNull()
    await click(button(tr.editor.close, top()))
    await settle(() => dialogs().length === 0, 'closed')
    await click(document.querySelector('[data-builtin="admin"] button'))
    await settle(() => dialogs().length > 0, 'the administrator role')
    expect(top().querySelectorAll('[data-area]').length).toBeGreaterThanOrEqual(5)
    expect(top().textContent).toContain(tr.keyLabel['tenant.users.read'])
    expect(top().textContent).not.toContain('tenant.users.read')
  })

  it('groups the permissions of a custom role in the editor, with plain labels and touch-sized checkboxes', async () => {
    await open()
    await settle(() => row(ids.auditors) !== null, 'the roles')
    await click(button(t.fmt.labeled(onButton(tr.edit), 'Auditors')))
    await settle(() => dialogs().length > 0, 'the editor')
    expect(top().querySelector('[data-area="data"], [data-area="audit"]')).not.toBeNull()
    expect(top().textContent).toContain(tr.keyLabel['tenant.audit.read'])
    expect(keyBox('tenant.audit.read')!.checked).toBe(true)
    expect(keyBox('tenant.audit.read')!.closest('label')!.className).toContain('min-h-11')
  })

  it('has a label for every permission of the organization and of a space', () => {
    const labels = tr.keyLabel as Record<string, string>
    for (const p of registries.permissions.filter((x) => x.scope === 'tenant'))
      expect(labels[p.name], p.name).toBeTruthy()
    for (const k of SPACE_KEYS) expect(tr.perm[k.permission], k.key).toBeTruthy()
    for (const k of grantableKeys()) expect(labels[k], k).toBeTruthy()
  })

  it('shows an example while there is no custom role', async () => {
    await open('roles', (d) => {
      d.admin.roles[ids.tenant] = []
      d.area.members[ids.space] = []
    })
    await settle(() => document.querySelector('[data-builtin]') !== null, 'the page')
    expect(text()).toContain(tr.noneExample.tenant)
    await goTab(tr.tabs.space)
    expect(text()).toContain(tr.noneExample.space)
  })

  it('starts a role from a template: the editor is filled with real permissions only', async () => {
    const { ROLE_TEMPLATES } = await import('@/lib/roleTemplates')
    expect(ROLE_TEMPLATES.filter((x) => x.level === 'tenant').length).toBeGreaterThanOrEqual(2)
    expect(ROLE_TEMPLATES.filter((x) => x.level === 'space').length).toBeGreaterThanOrEqual(2)
    const real = new Set(grantableKeys())
    const spaceReal = new Set(SPACE_KEYS.map((k) => k.key))
    for (const x of ROLE_TEMPLATES)
      for (const k of x.keys) expect((x.level === 'tenant' ? real : spaceReal).has(k), `${x.id}: ${k}`).toBe(true)

    await open()
    await settle(() => button(tr.create) !== null, 'the page')
    await click(button(tr.create))
    await settle(() => dialogs().length > 0, 'the editor')
    const first = ROLE_TEMPLATES.find((x) => x.level === 'tenant')!
    const pick = top().querySelector<HTMLElement>(`[data-template="${first.id}"]`)!
    expect(top().querySelector('[data-template="blank"]')).not.toBeNull()
    await click(pick)
    await settle(() => keyBox(first.keys[0])?.checked === true, 'the template applied')
    const ticked = [...top().querySelectorAll<HTMLInputElement>('input[data-key]')]
      .filter((i) => i.checked)
      .map((i) => i.dataset.key)
    expect(ticked.sort()).toEqual([...first.keys].sort())
    expect(top().querySelector<HTMLInputElement>('input:not([type="checkbox"])')!.value).toBe(
      (tr.templates as Record<string, { name: string }>)[first.id].name,
    )
    // Blank takes the permissions away again.
    await click(top().querySelector('[data-template="blank"]'))
    await settle(() => keyBox(first.keys[0])?.checked === false, 'blank')
    // A template is a start, not a lock: it saves what is ticked.
    await click(pick)
    await click(top().querySelector('button[type="submit"]'))
    await settle(() => sent().includes(`POST ${base()}`), 'the role made')
    expect(JSON.parse(m!.requests.find((r) => r.method === 'POST' && r.url === base())!.body!).keys.sort()).toEqual(
      [...first.keys].sort(),
    )
  })

  it('keeps a space role template to the permissions a space has, reading included', async () => {
    const { ROLE_TEMPLATES } = await import('@/lib/roleTemplates')
    await open('roles?tab=space')
    await settle(() => button(tr.create) !== null, 'the page')
    await click(button(tr.create))
    await settle(() => dialogs().length > 0, 'the editor')
    const x = ROLE_TEMPLATES.find((r) => r.level === 'space')!
    await click(top().querySelector(`[data-template="${x.id}"]`))
    await settle(() => keyBox('space.read')?.checked === true, 'applied')
    for (const k of x.keys) expect(keyBox(k)!.checked).toBe(true)
  })

  it('shows a reader the page and the built-in roles, with nothing to create', async () => {
    await open('roles', (d) => {
      asTenantAdmin(d)
      d.admin.scopeTenants.push(ids.tenant)
      d.admin.scopeKeys[ids.tenant] = ['tenant.settings.read', 'tenant.users.read']
    })
    await settle(() => row(ids.auditors) !== null, 'the roles')
    expect(text()).toContain(tr.intro)
    expect(text()).toContain(tr.readOnlyNote)
    expect(button(tr.create)).toBeNull()
    await click(document.querySelector('[data-builtin="admin"] button'))
    await settle(() => dialogs().length > 0, 'the built-in role')
    expect(top().querySelector('button[type="submit"]')).toBeNull()
  })
})

describe('review round 1', () => {
  const dialogKeys = () =>
    [...top().querySelectorAll<HTMLElement>('[data-slot="role-permissions"] [data-key]')]
      .map((e) => e.dataset.key)
      .sort()

  it('Back returns to the tab that was open before, through the history', async () => {
    await open()
    await settle(() => row(ids.auditors) !== null, 'the roles')
    await goTab(tr.tabs.space)
    await goTab(tr.tabs.org)
    await goTab(tr.tabs.space)
    await click(document.querySelector('[data-testid="back"]'))
    await settle(() => tabLink(tr.tabs.org)?.getAttribute('aria-current') === 'page', 'back to the organization tab')
    expect(locationText()).toContain('tab=org')
    await click(document.querySelector('[data-testid="back"]'))
    await settle(() => tabLink(tr.tabs.space)?.getAttribute('aria-current') === 'page', 'back to the space tab')
    expect(locationText()).toContain('tab=space')
  })

  it('opens a built-in role to exactly the permissions it holds', async () => {
    await open()
    await settle(() => row(ids.auditors) !== null, 'the roles')
    await click(document.querySelector('[data-builtin="member"] button'))
    await settle(() => dialogs().length > 0, 'member')
    expect(dialogKeys()).toEqual(['tenant.spaces.create'])
    await click(button(tr.editor.close, top()))
    await settle(() => dialogs().length === 0, 'closed')
    await click(document.querySelector('[data-builtin="viewer"] button'))
    await settle(() => dialogs().length > 0, 'viewer')
    expect(dialogKeys()).toEqual([])
    expect(top().textContent).toContain(tr.builtInNothing)
    await click(button(tr.editor.close, top()))
    await settle(() => dialogs().length === 0, 'closed')
    await goTab(tr.tabs.space)
    for (const [name, keys] of [
      ['viewer', ['space.read']],
      ['editor', ['space.read', 'space.write']],
      ['owner', ['space.manage', 'space.members.manage', 'space.read', 'space.write']],
    ] as const) {
      await click(document.querySelector(`[data-builtin="${name}"] button`))
      await settle(() => dialogs().length > 0, name)
      expect(dialogKeys(), name).toEqual([...keys])
      if (name === 'viewer') {
        expect(top().textContent).not.toContain(tr.perm.manage)
        expect(top().textContent).not.toContain(tr.perm.write)
      }
      await click(button(tr.editor.close, top()))
      await settle(() => dialogs().length === 0, 'closed')
    }
  })

  it('leaves a template permission out while the feature it needs is off', async () => {
    await open('roles', (d) => setSite(d, 'features.tenantAudit', false))
    await settle(() => button(tr.create) !== null, 'the page')
    await click(button(tr.create))
    await settle(() => keyBox('tenant.audit.read')?.disabled === true, 'the audit key off')
    await click(top().querySelector('[data-template="auditor"]'))
    await settle(() => keyBox('tenant.users.read')?.checked === true, 'applied')
    expect(keyBox('tenant.audit.read')!.checked).toBe(false)
    expect(keyBox('tenant.usage.read')!.checked).toBe(true)
  })

  it('offers each level only its own templates', async () => {
    const { ROLE_TEMPLATES } = await import('@/lib/roleTemplates')
    const ids_ = (level: string) => ['blank', ...ROLE_TEMPLATES.filter((x) => x.level === level).map((x) => x.id)]
    const offered = () => [...top().querySelectorAll<HTMLElement>('[data-template]')].map((e) => e.dataset.template)
    await open()
    await settle(() => button(tr.create) !== null, 'the page')
    await click(button(tr.create))
    await settle(() => dialogs().length > 0, 'the editor')
    expect(offered()).toEqual(ids_('tenant'))
    await click(button(tr.editor.cancel, top()))
    await settle(() => dialogs().length === 0, 'closed')
    await goTab(tr.tabs.space)
    await click(button(tr.create))
    await settle(() => dialogs().length > 0, 'the space editor')
    expect(offered()).toEqual(ids_('space'))
  })

  it('does not replace what was entered when a template is picked, unless confirmed', async () => {
    await open()
    await settle(() => button(tr.create) !== null, 'the page')
    await click(button(tr.create))
    await settle(() => dialogs().length > 0, 'the editor')
    const name = () => top().querySelector<HTMLInputElement>('input:not([type="checkbox"])')!
    await type(name(), 'My own role')
    await click(keyBox('tenant.groups.read'))
    await click(top().querySelector('[data-template="memberAdmin"]'))
    await settle(() => top().querySelector('[data-slot="template-confirm"]') !== null, 'the question')
    expect(name().value).toBe('My own role')
    expect(keyBox('tenant.groups.read')!.checked).toBe(true)
    expect(keyBox('tenant.users.read')!.checked).toBe(false)
    // Declined: nothing changes.
    await click(button(tr.editor.keep, top()))
    await settle(() => top().querySelector('[data-slot="template-confirm"]') === null, 'dismissed')
    expect(name().value).toBe('My own role')
    expect(keyBox('tenant.users.read')!.checked).toBe(false)
    // Blank asks as well.
    await click(top().querySelector('[data-template="blank"]'))
    await settle(() => top().querySelector('[data-slot="template-confirm"]') !== null, 'the question for blank')
    expect(name().value).toBe('My own role')
    await click(button(tr.editor.keep, top()))
    // Confirmed: replaced.
    await click(top().querySelector('[data-template="memberAdmin"]'))
    await click(button(tr.editor.replace, top()))
    await settle(() => keyBox('tenant.users.read')?.checked === true, 'replaced')
    expect(name().value).toBe(tr.templates.memberAdmin.name)
    expect(keyBox('tenant.groups.read')!.checked).toBe(true)
  })
})

describe('the words of the roles page', () => {
  it('has no casual wording in the Chinese texts', async () => {
    const src = (await import('@/i18n/roles/zh-CN.ts?raw')).default
    const lines = src.split('\n').filter((l) => !l.trim().startsWith('//'))
    const markers = [
      '你',
      '一下',
      '吧',
      '啦',
      '一直',
      '所以',
      '没有成功',
      '人员',
      '收回',
      '就够',
      '比如',
      '再新建',
      '别人',
      '自己的',
      '把站点',
      '不加入',
      '它们',
      '会留下',
      '只有内置',
    ]
    for (const m of markers)
      expect(
        lines.filter((l) => l.includes(m)),
        m,
      ).toEqual([])
  })

  it('names the tabs as the page and the dialogs do', () => {
    expect(tr.tabs.org).toBe('组织角色')
    expect(tr.tabs.space).toBe('空间角色')
  })

  it('describes the built-in member role by what it holds', () => {
    expect(tr.builtInDesc.tenant.member).toBe('可访问其所属的空间并创建新空间，不含管理权限。')
  })
})

describe('each action tells its own failure', () => {
  const boom = { code: 'boom' }
  const alertText = () => top().querySelector('[role="alert"]')?.textContent ?? ''

  it('has a message for each of save, delete, grant, revoke and adding a role', () => {
    const f = tr.errors.failed as Record<string, string>
    expect(Object.keys(f).sort()).toEqual(['addRole', 'delete', 'grant', 'revoke', 'save'])
    expect(new Set(Object.values(f)).size).toBe(5)
  })

  it('says a failed save could not be saved', async () => {
    await open()
    await settle(() => button(tr.create) !== null, 'the page')
    await click(button(tr.create))
    await settle(() => dialogs().length > 0, 'the editor')
    await type(top().querySelector<HTMLInputElement>('input:not([type="checkbox"])')!, 'Fresh')
    m!.fx.fail('POST', base(), 500, boom)
    await click(top().querySelector('button[type="submit"]'))
    await settle(() => alertText() !== '', 'the failure')
    expect(alertText()).toContain(tr.errors.failed.save)
  })

  it('says a failed delete could not be deleted', async () => {
    await open()
    await settle(() => row(ids.auditors) !== null, 'the roles')
    await click(button(t.fmt.labeled(tr.more, 'Auditors')))
    await settle(() => menuItem(tr.delete) !== undefined, 'the menu')
    await click(menuItem(tr.delete))
    await settle(() => dialogs().length > 0, 'the question')
    m!.fx.fail('DELETE', `${base()}/${ids.auditors}`, 500, boom)
    await click(button(tr.del.confirm, top()))
    await settle(() => alertText() !== '', 'the failure')
    expect(alertText()).toContain(tr.errors.failed.delete)
  })

  it('says a failed revoke could not be revoked, and a failed grant could not be granted', async () => {
    await open()
    await settle(() => row(ids.auditors) !== null, 'the roles')
    await click(button(t.fmt.labeled(onButton(tr.edit), 'Auditors')))
    await click(tab(tr.editor.tabHolders(1)))
    const section = () => top().querySelector('[data-slot="role-holders-section"]')!
    await settle(() => section().querySelector('[data-holders="user"] [data-holder]') !== null, 'the holders')
    m!.fx.fail('DELETE', `${base()}/${ids.auditors}/holders/user/${ids.bob}`, 500, boom)
    await click(section().querySelector(`[data-holder="${ids.bob}"] button`))
    await settle(() => menuItem(tr.holders.remove) !== undefined, 'the menu')
    await click(menuItem(tr.holders.remove))
    await settle(() => section().textContent!.includes(tr.errors.failed.revoke), 'the revoke failure')
    expect(section().textContent).not.toContain(tr.errors.failed.save)
    await click(button(tr.holders.add, section().querySelector('[data-holders="user"]')!))
    await settle(() => dialogs().length === 2, 'the picker')
    const picker = () => top().querySelector('[data-slot="holder-picker"]')!
    await type(picker().querySelector<HTMLInputElement>('input[type="search"]')!, 'ann')
    await settle(() => picker().querySelector('input[type="checkbox"]') !== null, 'a match')
    await click(picker().querySelector('input[type="checkbox"]'))
    m!.fx.fail('PUT', `${base()}/${ids.auditors}/holders/user/${ids.ann}`, 500, boom)
    await click(button(tr.holders.addSelected(1), top()))
    await settle(() => alertText() !== '', 'the grant failure')
    expect(alertText()).toContain(tr.errors.failed.grant)
  })

  it("says so on a member's page when adding or revoking a role fails", async () => {
    await open('users')
    await settle(() => document.querySelector(`[data-member="${ids.bob}"]`) !== null, 'the members')
    await click(document.querySelector(`[data-member="${ids.bob}"] button[aria-label*="${tc.members.more}"]`))
    await settle(() => menuItem(tr.subject.manage) !== undefined, 'the menu')
    await click(menuItem(tr.subject.manage))
    await settle(() => top().querySelector(`[data-role="${ids.auditors}"]`) !== null, "bob's role")
    m!.fx.fail('DELETE', `${base()}/${ids.auditors}/holders/user/${ids.bob}`, 500, boom)
    await click(top().querySelector(`[data-role="${ids.auditors}"] button`))
    await settle(() => menuItem(tr.subject.remove) !== undefined, 'the menu')
    await click(menuItem(tr.subject.remove))
    await settle(() => top().textContent!.includes(tr.errors.failed.revoke), 'the revoke failure')
    // Add a role for someone who holds none.
    await m!.unmount()
    await open('users')
    await settle(() => document.querySelector(`[data-member="${ids.ann}"]`) !== null, 'the members')
    await click(document.querySelector(`[data-member="${ids.ann}"] button[aria-label*="${tc.members.more}"]`))
    await settle(() => menuItem(tr.subject.manage) !== undefined, 'the menu')
    await click(menuItem(tr.subject.manage))
    await settle(() => top().querySelector('[data-add="role"]') !== null, 'the button')
    await click(top().querySelector('[data-add="role"]'))
    await settle(() => top().querySelector('select') !== null, 'the picker')
    await type(top().querySelector<HTMLSelectElement>('select')!, ids.auditors)
    m!.fx.fail('PUT', `${base()}/${ids.auditors}/holders/user/${ids.ann}`, 500, boom)
    await click(button(tr.subject.confirm, top()))
    await settle(() => top().textContent!.includes(tr.errors.failed.addRole), 'the add failure')
    expect(top().querySelector<HTMLSelectElement>('select')!.value).toBe(ids.auditors)
  })
})
