// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useState } from 'react'
import { Route, Routes } from 'react-router'
import { keys, useSpaces } from '@/api/hooks'
import type { GeneralAccess, SpaceSharing } from '@/api/types'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { t } from '@/i18n'
import { tg } from '@/i18n/groups'
import { tp } from '@/i18n/people'
import { tr } from '@/i18n/roles'
import { tps } from '@/i18n/pageSharing'
import { tsh } from '@/i18n/sharing'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { addGroup, addPerson } from '@/api/fixtures/data/scenes'
import { ShareDialog } from './ShareDialog'

// The Share dialog of a space, against the fixture server: only widening asks, a refused save puts the old choice back,
// and on a phone it is a sheet.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const ORG = '01TNSHARE1'

function Opened({ id }: { id: string }) {
  const space = useSpaces().data?.spaces.find((s) => s.id === id)
  const [open, setOpen] = useState(true)
  return space ? <ShareDialog open={open} onOpenChange={setOpen} space={space} /> : null
}

const dialog = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]')
const text = () => dialog()?.textContent ?? ''
const who = () => dialog()!.querySelector<HTMLButtonElement>('[data-slot="general-who"]')!
const what = () => dialog()!.querySelector<HTMLButtonElement>('[data-slot="general-what"]')
const org = tsh.whoOrganization('Acme')
// What the two controls show.
const shown = () => [who(), what()].filter((e) => !!e && !e.closest('[inert]')).map((e) => e!.textContent?.trim())
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
const button = (label: string) =>
  [...(dialog()?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === label)
const puts = () => m!.requests.filter((r) => r.method === 'PUT' && r.url.endsWith('/sharing'))
const holders = () =>
  [...dialog()!.querySelectorAll('[data-slot="share-people"] > li:not([aria-hidden])')].map((e) => e.textContent)

async function choose(control: () => Element | null, label: string) {
  await click(control())
  await settle(() => items().length > 0, 'the choices')
  await click(items().find((e) => e.textContent?.startsWith(label)))
}

async function open(access: 'none' | 'read' | 'edit' = 'none') {
  let id = ''
  m = await mount(
    <Routes>
      <Route path="/s/:space" element={<Opened id="01FSHARED1" />} />
    </Routes>,
    {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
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
        const made = fx.call('POST', '/api/spaces', { name: 'Team' }).body as { id: string }
        id = made.id
        const s = d.spaces.find((x) => x.info.id === id)!
        s.info.id = '01FSHARED1'
        s.tenant = ORG
        s.access = access
        return ['/s/01FSHARED1']
      },
    },
  )
  await settle(() => dialog()?.querySelector('[data-slot="general-who"]') != null, 'the access')
}

describe('the Share dialog of a space', () => {
  it('asks before the access becomes wider, and Back keeps the old choice', async () => {
    await open()
    await choose(who, org)
    await settle(() => text().includes(tsh.openText('Acme')), 'the question')
    expect(puts()).toHaveLength(0)
    await click(button(tsh.back))
    await settle(() => !text().includes(tsh.openText('Acme')), 'back')
    expect(shown()).toEqual([tsh.whoMembers])
    // The focus is back on the control it came from.
    expect(document.activeElement).toBe(who())
    await choose(who, org)
    await settle(() => text().includes(tsh.openText('Acme')), 'the question')
    await click(button(tsh.open))
    await settle(() => puts().length === 1 && !text().includes(tsh.openText('Acme')), 'saved')
    await settle(() => shown().join() === [org, tsh.canRead].join(), 'who and what')
    await choose(what, tsh.canEdit)
    await settle(() => text().includes(tsh.editText('Acme')), 'the question')
    await click(button(tsh.allow))
    await settle(() => shown().join() === [org, tsh.canEdit].join(), 'the new choice')
    expect(document.activeElement).toBe(what())
  })

  it('narrows at once', async () => {
    await open('edit')
    await choose(what, tsh.canRead)
    await settle(() => puts().length === 1, 'saved')
    await settle(() => shown().join() === [org, tsh.canRead].join(), 'the new choice')
    expect(text()).not.toContain(tsh.openText('Acme'))
    await choose(who, tsh.whoMembers)
    await settle(() => puts().length === 2, 'saved')
    await settle(() => shown().join() === tsh.whoMembers, 'members only, with nothing to give')
    expect(text()).toContain(tsh.whoMembersAbout)
  })

  it('returns to the stored choice when the save is refused', async () => {
    await open('read')
    // A limit that came in between.
    m!.fx.data.admin.settings.find((s) => s.key === 'sharing.maxEdit')!.site.value = 'members'
    await choose(what, tsh.canEdit)
    await settle(() => text().includes(tsh.editText('Acme')), 'the question')
    await click(button(tsh.allow))
    await settle(() => text().includes(tsh.saveFailed), 'the failure')
    expect(shown()).toEqual([org, tsh.canRead])
  })

  it('moves to the question with no motion for who asked for less', async () => {
    const played = vi.fn()
    Object.assign(Element.prototype, { animate: played })
    exitGhostSwitch.off = false
    const media = vi.spyOn(window, 'matchMedia').mockImplementation(
      (q: string) =>
        ({
          matches: q.includes('reduced-motion'),
          media: q,
          addEventListener() {},
          removeEventListener() {},
        }) as never,
    )
    try {
      await open()
      await choose(who, org)
      await settle(() => text().includes(tsh.openText('Acme')), 'the question')
      expect(played).not.toHaveBeenCalled()
    } finally {
      exitGhostSwitch.off = true
      media.mockRestore()
      delete (Element.prototype as { animate?: unknown }).animate
    }
  })

  it('shows no level that does not exist yet, and is a sheet on a phone', async () => {
    await open()
    expect(dialog()!.getAttribute('data-sheet')).toBe('')
    await click(who())
    await settle(() => items().length > 0, 'the choices')
    expect(items().map((e) => e.textContent)).toEqual([
      tsh.whoMembers + tsh.whoMembersAbout,
      org + tsh.whoOrganizationAbout,
      tps.who.signedIn + tps.about.signedIn('Acme'),
    ])
    expect(who().className).toContain('touch-hit-y')
  })
})

it('shows an access of a newer server by its name, and leaves it alone', async () => {
  await open('read')
  const newer = { who: 'anyone', access: 'read' } as unknown as GeneralAccess
  await act(async () =>
    m!.qc.setQueryData<SpaceSharing>(keys.sharing('01FSHARED1'), (v) => v && { ...v, general: newer, inEffect: newer }),
  )
  const fixed = () => dialog()!.querySelector('[data-slot="general-fixed"]')
  await settle(() => fixed() !== null, 'the access, fixed')
  expect(fixed()!.textContent).toContain('anyone')
  expect(text()).not.toContain(tsh.whoMembers)
  expect(who()).toBeNull()
})

describe('the people with access', () => {
  // The organization has Carol too, who is not in the space yet.
  async function withCarol() {
    await open('read')
    const { data } = m!.fx
    const carol = addPerson(data, 'carol', { name: 'Carol' })
    data.admin.members[ORG].push({ ...data.admin.members[ORG][0], userId: carol.id })
    return { carol, data }
  }
  async function withCarolInIt() {
    const made = await withCarol()
    expect(m!.fx.call('POST', '/api/spaces/01FSHARED1/members', { username: 'carol', role: 'viewer' }).status).toBe(200)
    await act(() => m!.qc.invalidateQueries())
    await settle(() => row(made.carol.id) !== null, 'in the list')
    return made
  }
  const row = (id: string) => dialog()!.querySelector(`[data-holder="${id}"]`)
  const role = (id: string) => row(id)!.querySelector<HTMLButtonElement>('button')!

  it('adds someone on a second step, who is then in the list', async () => {
    const { carol } = await withCarol()
    await settle(() => holders().length === 1, 'the one member')
    // One's own role is not changed here.
    expect(dialog()!.querySelector('[data-slot="share-people"] button')).toBeNull()
    await click(button(tsh.addPeople))
    await settle(() => text().includes(tsh.addTitle('Team')), 'the second step')
    expect(document.activeElement?.getAttribute('type')).toBe('search')
    await type(document.activeElement as HTMLInputElement, 'carol')
    await settle(() => !!dialog()!.querySelector('input[type="checkbox"]'), 'the person')
    await click(dialog()!.querySelector('input[type="checkbox"]'))
    await click(button(tp.addSelected(1)))
    await settle(() => row(carol.id) !== null, 'in the list')
    expect(text()).not.toContain(tsh.addTitle('Team'))
    expect(role(carol.id).textContent).toBe(t.roles.viewer)
    expect(document.activeElement?.textContent).toBe(tsh.addPeople)
  })

  it('changes a role, and asks before someone is taken out', async () => {
    const { carol, data } = await withCarolInIt()
    await choose(() => role(carol.id), t.roles.editor)
    await settle(() => role(carol.id).textContent === t.roles.editor, 'the new role')
    const remove = async () => {
      await click(role(carol.id))
      await settle(() => items().length > 0, 'the menu')
      await click([...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent === tsh.removeRow))
      await settle(() => text().includes(t.members.removeTitle), 'the question')
    }
    await remove()
    // The organization still lets them in, and it says so.
    expect(text()).toContain(tsh.removeStill(carol.name, 'Acme'))
    await click(button(tsh.back))
    await settle(() => row(carol.id) !== null, 'still there')
    expect(document.activeElement).toBe(role(carol.id))
    await remove()
    await click(button(t.members.removeConfirm))
    await settle(() => row(carol.id) === null && holders().length === 1, 'gone')
    expect(data.area.members['01FSHARED1'].map((x) => x.userId)).not.toContain(carol.id)
    expect(document.activeElement?.textContent).toBe(tsh.addPeople)
  })

  it('says why someone could not be taken out, and keeps them', async () => {
    const { carol } = await withCarolInIt()
    const real = globalThis.fetch
    globalThis.fetch = async (input, init) =>
      init?.method === 'DELETE'
        ? new Response(JSON.stringify({ error: 'takeover_required', message: 'no' }), {
            status: 403,
            // What a server's answer is known by (api/exchange).
            headers: { 'content-type': 'application/json', 'PetalBook-API': '1' },
          })
        : real(input, init)
    try {
      await click(role(carol.id))
      await settle(() => items().length > 0, 'the menu')
      await click([...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent === tsh.removeRow))
      await settle(() => text().includes(t.members.removeTitle), 'the question')
      await click(button(t.members.removeConfirm))
      await settle(() => text().includes(tr.space.takeover), 'the refusal')
      expect(row(carol.id)!.getAttribute('aria-busy')).toBeNull()
    } finally {
      globalThis.fetch = real
    }
  })

  it('says what stays open when a group, or someone in one, is taken out', async () => {
    const { carol, data } = await withCarolInIt()
    const group = addGroup(data, 'Design', [carol.id]).id
    m!.fx.call('POST', '/api/spaces/01FSHARED1/groups', { groupId: group, role: 'editor' })
    await act(() => m!.qc.invalidateQueries())
    await settle(() => row(group) !== null, 'the group')
    // What they hold through the group is said beside their own role.
    expect(row(carol.id)!.textContent).toContain(tg.space.viaGroups)
    expect(row(carol.id)!.textContent).toContain(tg.space.effective(t.roles.editor))
    const ask = async (id: string) => {
      await click(role(id))
      await settle(() => items().length > 0, 'the menu')
      await click([...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent === tsh.removeRow))
      await settle(() => !!button(tsh.back), 'the question')
    }
    await ask(group)
    expect(text()).toContain(tsh.removeStill('Design', 'Acme'))
    await click(button(tsh.back))
    await settle(() => row(group) !== null, 'the list')
    await choose(who, tsh.whoMembers)
    await settle(() => shown().join() === tsh.whoMembers, 'closed')
    await ask(carol.id)
    expect(text()).toContain(tsh.removeInGroup('Carol'))
  })

  it('says a failure that comes after the dialog is closed', async () => {
    await withCarol()
    await settle(() => shown().length === 2, 'the choice')
    const real = globalThis.fetch
    let fail = () => {}
    globalThis.fetch = (input, init) =>
      init?.method === 'PUT'
        ? new Promise((answer) => {
            fail = () =>
              answer(
                new Response(JSON.stringify({ error: 'takeover_required', message: 'no' }), {
                  status: 403,
                  headers: { 'content-type': 'application/json', 'PetalBook-API': '1' },
                }),
              )
          })
        : real(input, init)
    try {
      await choose(who, tsh.whoMembers)
      await click(button(tsh.done))
      await settle(() => dialog() === null, 'closed')
      await act(async () => fail())
      await settle(() => document.body.textContent!.includes(tsh.saveFailed), 'said all the same')
    } finally {
      globalThis.fetch = real
    }
  })

  // A hundred people and a group beside the owner, all with long names.
  const LONG = 'Maximiliane Alexandrina von Hohenstaufen-Wittelsbach'
  async function withHundred() {
    const { data } = await withCarol()
    const members = m!.fx.data.area.members['01FSHARED1']
    const ids: string[] = []
    for (let i = 0; i < 100; i++) {
      const p = addPerson(data, `person${i}`, { name: `${LONG} ${i}` })
      ids.push(p.id)
      members.push({ userId: p.id, role: 'viewer' })
    }
    const group = addGroup(data, `Research ${LONG}`, []).id
    m!.fx.call('POST', '/api/spaces/01FSHARED1/groups', { groupId: group, role: 'viewer' })
    await act(() => m!.qc.invalidateQueries())
    await settle(() => !!button(tsh.showAll(102)), 'the way to the rest')
    return { ids, group }
  }
  const box = () => dialog()!.querySelector<HTMLElement>('[data-slot="share-people-box"]')!
  const field = () => dialog()!.querySelector<HTMLInputElement>('input[type="search"]')

  it('shows six of a hundred, and the rest when asked, in a box that takes the focus', async () => {
    await withHundred()
    expect(holders()).toHaveLength(6)
    await click(button(tsh.showAll(102)))
    await settle(() => holders().length === 102, 'all of them')
    expect(button(tsh.showAll(102))).toBeUndefined()
    expect(document.activeElement).toBe(box())
    expect(box().getAttribute('aria-labelledby')).toBe('share-people-title')
  })

  it('finds people by name and username and groups by name, from ten on', async () => {
    const { ids, group } = await withHundred()
    await type(field()!, 'PERSON42')
    await settle(() => holders().length === 1 && row(ids[42]) !== null, 'by username')
    await type(field()!, 'wittelsbach 7')
    await settle(() => holders().length === 11, 'by name')
    await type(field()!, 'reséarch')
    await settle(() => holders().length === 1 && row(group) !== null, 'the group')
    await type(field()!, 'nobody at all')
    await settle(() => box().textContent === tsh.noPeopleMatch, 'nothing')
    await type(field()!, '')
    await settle(() => holders().length === 6, 'six again')
  })

  it('has no search for a few', async () => {
    await withCarolInIt()
    expect(field()).toBeNull()
  })

  it('keeps the place and the search through a change and a removal', async () => {
    const { ids } = await withHundred()
    await click(button(tsh.showAll(102)))
    await type(field()!, 'wittelsbach')
    await settle(() => holders().length === 101, 'found')
    box().scrollTop = 1500
    await act(async () => void box().dispatchEvent(new Event('scroll')))
    await choose(() => role(ids[42]), t.roles.editor)
    await settle(() => role(ids[42]).textContent === t.roles.editor, 'the new role')
    expect(box().scrollTop).toBe(1500)
    await click(role(ids[42]))
    await settle(() => items().length > 0, 'the menu')
    await click([...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent === tsh.removeRow))
    await settle(() => !!button(t.members.removeConfirm), 'the question')
    await click(button(t.members.removeConfirm))
    await settle(() => box() !== null && row(ids[42]) === null, 'gone')
    expect(box().scrollTop).toBe(1500)
    expect(field()!.value).toBe('wittelsbach')
  })

  it('lists everyone chosen to be added, and takes one back', async () => {
    const { carol, data } = await withCarol()
    const dan = addPerson(data, 'carolus', { name: LONG })
    data.admin.members[ORG].push({ ...data.admin.members[ORG][0], userId: dan.id })
    await settle(() => holders().length === 1, 'the list')
    await click(button(tsh.addPeople))
    await settle(() => field() !== null, 'the second step')
    await type(field()!, 'carol')
    const ticks = () => [...dialog()!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
    await settle(() => ticks().length === 2, 'both')
    for (const x of ticks()) await click(x)
    const chosen = () => dialog()!.querySelector('[data-slot="picked"]')!
    expect(chosen().querySelectorAll('li')).toHaveLength(2)
    await click(chosen().querySelector(`[aria-label="${tp.unpick(carol.name)}"]`))
    await settle(() => !!button(tp.addSelected(1)), 'one left')
    expect(ticks().filter((x) => x.checked)).toHaveLength(1)
    expect(document.activeElement?.getAttribute('aria-label')).toBe(tp.unpick(LONG))
  })
})
