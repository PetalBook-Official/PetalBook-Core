// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { addPerson } from '@/api/fixtures/data/scenes'
import type { BatchAnswer } from '@/api/peopleTypes'
import { t } from '@/i18n'
import { tbl } from '@/i18n/blocking'
import { tp } from '@/i18n/people'
import { tr } from '@/i18n/roles'
import { click, installDomShims, mount, press, settle, type, type FxMounted } from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// Choosing whom to invite: the role with its marks, what is chosen, many of them, pasting, and sending them.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
let spaceId = ''
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const adder = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]')!
const search = () => adder().querySelector<HTMLInputElement>('#add-people-search')!
const chips = () => [...adder().querySelectorAll('[data-slot="picked-chips"] > li:not([aria-hidden])')]
const chipsNames = () =>
  chips().flatMap((li) => li.querySelector('button[data-pick]')?.getAttribute('aria-label') ?? [])
const listRows = () => [...adder().querySelectorAll('[data-slot="picked-list"] li:not([aria-hidden])')]
const listSearch = () => adder().querySelector<HTMLInputElement>('[data-slot="picked"] [data-slot="list-search"]')
const button = (label: string) =>
  [...adder().querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
  )
const note = () => adder().querySelector('[data-slot="pasted"]')?.textContent ?? ''
const roleField = () => adder().querySelector<HTMLButtonElement>('#add-people-role')!
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
const batches = () => m!.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/members/batch'))
const mail = (n: number) => Array.from({ length: n }, (_, i) => `p${String(i).padStart(4, '0')}@example.org`)

async function paste(text: string) {
  const e = new Event('paste', { bubbles: true, cancelable: true })
  Object.assign(e, { clipboardData: { getData: () => text } })
  await act(async () => void search().dispatchEvent(e))
  return e
}

async function open() {
  m = await mount(
    <Routes>
      <Route path="/settings/:section?" element={<SettingsRoute />} />
    </Routes>,
    {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        spaceId = (fx.call('POST', '/api/spaces', { name: 'Team' }).body as { id: string }).id
        addPerson(fx.data, 'tang')
        fx.data.admin.settings.find((s) => s.key === 'people.homeSearch')!.site.value = 'all'
        localStorage.setItem('pb.space', spaceId)
        return ['/settings/members']
      },
    },
  )
  const invite = () =>
    [...document.querySelectorAll<HTMLElement>('[data-slot="settings-dialog"] button')].find(
      (b) => b.textContent?.trim() === tbl.members.invite,
    )
  await settle(() => !!invite(), 'the members')
  await click(invite())
  await settle(() => adder() !== null, 'the add dialog')
}

describe('pasting addresses', () => {
  it('chooses two or more at once, empties the field and says how many', async () => {
    await open()
    const e = await paste('a@example.org, B@example.org；\n<c@example.org>. a@example.org')
    expect(e.defaultPrevented).toBe(true)
    expect(search().value).toBe('')
    expect(chipsNames()).toEqual(['a@example.org', 'B@example.org', 'c@example.org'].map(tp.unpick))
    expect(note()).toBe(tp.pasted(3))
    await type(search(), 'x')
    expect(note()).toBe('')
  })

  it('shows no empty box of answers once somebody is chosen, until something is typed', async () => {
    await open()
    const answers = () => adder().querySelector('[data-slot="pick-answers"]')
    expect(answers()).not.toBeNull()
    await paste('ann@example.org, bo@example.org')
    await settle(() => answers() === null, 'the box is gone')
    await type(search(), 'ta')
    await settle(() => answers() !== null, 'the box is back')
  })

  it('leaves what is no address in the field', async () => {
    await open()
    await paste('Li Na <li@example.org>, Wang <wang@example.org>')
    expect(search().value).toBe('Li Na Wang')
    expect(chips()).toHaveLength(2)
  })

  it('leaves out the ones invited already, and says so', async () => {
    await open()
    await paste('sam@example.org kim@example.org')
    await click(button(tbl.members.inviteSelected(2)))
    await settle(() => adder() === null, 'sent')
    await click(
      [...document.querySelectorAll<HTMLElement>('[data-slot="settings-dialog"] button')].find(
        (b) => b.textContent?.trim() === tbl.members.invite,
      ),
    )
    await settle(() => adder() !== null, 'the add dialog')
    await paste('sam@example.org kim@example.org new@example.org')
    expect(chipsNames()).toEqual([tp.unpick('new@example.org')])
    expect(note()).toBe(tp.pasted(1) + tp.pastedInvited(2))
  })

  it('leaves a single address to the field', async () => {
    await open()
    const e = await paste('a@example.org')
    expect(e.defaultPrevented).toBe(false)
    expect(chips()).toHaveLength(0)
  })
})

describe('many chosen', () => {
  it('shows six, and all of them in a list that is searched and drawn in steps', async () => {
    await open()
    await paste(mail(100).join(' '))
    expect(chips().filter((li) => li.querySelector('[data-pick]'))).toHaveLength(6)
    expect(listSearch()).toBeNull()
    await click(button(tp.viewAll(100)))
    expect(chips()).toHaveLength(0)
    expect(listRows()).toHaveLength(30)
    await click(button(t.longList.showMore(30)))
    expect(listRows()).toHaveLength(60)
    await type(listSearch()!, 'p0099')
    expect(listRows()).toHaveLength(1)
    await click(button(tp.showFewer))
    expect(listSearch()).toBeNull()
    expect(document.activeElement).toBe(button(tp.viewAll(100)))
  })

  it('takes one out of the long list, keeps the place, and goes back to chips at six', async () => {
    await open()
    await paste(mail(8).join(' '))
    await click(button(tp.viewAll(8)))
    await click(button(tp.unpick('p0002@example.org')))
    expect(listRows()).toHaveLength(7)
    expect(document.activeElement?.getAttribute('aria-label')).toBe(tp.unpick('p0003@example.org'))
    // A search with fewer than ten is a search too.
    await type(listSearch()!, 'p0007')
    expect(listRows()).toHaveLength(1)
    await type(listSearch()!, '')
    await click(button(tp.unpick('p0007@example.org')))
    expect(listSearch()).toBeNull()
    expect(chips()).toHaveLength(6)
    expect(document.activeElement?.getAttribute('aria-label')).toBe(tp.unpick('p0006@example.org'))
  })

  it('empties with one press', async () => {
    await open()
    await paste(mail(20).join(' '))
    await click(button(tp.clearSelected))
    expect(adder().querySelector('[data-slot="picked"]')).toBeNull()
  })
})

describe('sending many', () => {
  it('sends 300 in one request', async () => {
    await open()
    await paste(mail(300).join(' '))
    await click(button(tbl.members.inviteSelected(300)))
    await settle(() => adder() === null, 'sent')
    expect(batches()).toHaveLength(1)
    expect(JSON.parse(batches()[0].body!).rows).toHaveLength(300)
  })

  it('splits more than the server takes at once', async () => {
    await open()
    await paste(mail(1001).join(' '))
    await click(button(tbl.members.inviteSelected(1001)))
    await settle(() => adder() === null, 'sent')
    expect(batches().map((b) => JSON.parse(b.body!).rows.length)).toEqual([1000, 1])
  })

  it('says what the hourly limit stopped, and keeps those chosen', async () => {
    await open()
    const all = mail(300)
    m!.fx.reply('POST', `/api/spaces/${spaceId}/members/batch`, {
      dryRun: false,
      results: all.map((user, i) => ({
        row: i + 1,
        user,
        role: 'editor',
        status: i < 50 ? 'invited' : 'failed',
        ...(i < 50 ? {} : { code: 'rate_limited' as const }),
      })),
      summary: { invited: 50, failed: 250 },
    } satisfies BatchAnswer)
    await paste(all.join(' '))
    await click(button(tbl.members.inviteSelected(300)))
    await settle(() => !!button(tbl.members.inviteSelected(250)), 'the rest')
    expect(adder().textContent).toContain(tbl.members.sent(50))
    expect(adder().textContent).toContain(tbl.members.notInvited(250, tbl.members.hourLimitNow))
    expect(adder().textContent).not.toContain('p0299@example.org:')
    expect(chipsNames()[0]).toBe(tp.unpick('p0050@example.org'))
  })
})

describe('the role field', () => {
  it('says its value, is used by the keyboard, and takes the focus back', async () => {
    await open()
    expect(roleField().getAttribute('aria-label')).toBe(t.fmt.labeled(tp.role, t.roles.editor))
    expect(roleField().querySelectorAll('svg').length).toBe(2)
    await act(async () => roleField().focus())
    await press(roleField(), 'ArrowDown')
    await settle(() => items().length === 3, 'the menu')
    expect(items().every((i) => i.querySelector('svg'))).toBe(true)
    await settle(() => items().includes(document.activeElement as HTMLElement), 'focus in the menu')
    await press(document.activeElement!, 'End')
    await settle(() => document.activeElement === items()[2], 'the last')
    await press(document.activeElement!, 'Enter')
    await settle(() => items().length === 0, 'closed')
    expect(roleField().textContent).toBe(t.roles.viewer)
    expect(document.activeElement).toBe(roleField())
  })

  it('shows Owner disabled, with its reason, while an address is chosen', async () => {
    await open()
    await paste('a@example.org b@example.org')
    await click(roleField())
    await settle(() => items().length === 3, 'the menu')
    expect(items()[0].getAttribute('aria-disabled')).toBe('true')
    expect(items()[0].textContent).toContain(tbl.members.ownerLater)
    expect(items()[1].textContent).not.toContain(tr.space.notAssignable)
  })
})
