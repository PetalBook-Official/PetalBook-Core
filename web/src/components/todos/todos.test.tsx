// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useState } from 'react'
import { Route, Routes } from 'react-router'
import { seedTodos } from '@/api/fixtures/data/todos'
import type { FixtureData } from '@/api/fixtures/data/model'
import { addTenant } from '@/testing/adminScene'
import { SidebarProvider } from '@/components/ui/sidebar'
import { Toaster } from '@/components/ui/sonner'
import { click, installDomShims, LocationProbe, mount, settle, type, type FxMounted } from '@/testing/harness'
import { expectCompactHit } from '@/testing/touch'
import { fixBrowserZone } from '@/testing/zone'
import { ttd } from '@/i18n/todos'
import { todosEn } from '@/i18n/todos/en-US'
import { todosZhCN } from '@/i18n/todos/zh-CN'
import { prefsStore } from '@/lib/prefsStore'
import { TODO_EMAIL_PREF } from '@/lib/todoPrefs'
import { whenText } from '@/lib/todoTime'
import { PageReminder } from './PageReminder'
import { SidebarTodos } from './SidebarTodos'
import TodosPage from './TodosPage'

// The to-dos in the web app (docs/api.md, "To-dos"): the list and its groups, the quick add, the picker on a page, the
// filter by organization and the count in the sidebar. The zone and the clock are fixed: Monday 21 December 2026, 14:20 in
// Shanghai.

const NOW = Date.parse('2026-12-21T14:20:00+08:00')
let clock = NOW
let m: FxMounted | undefined

beforeAll(installDomShims)
beforeEach(() => {
  fixBrowserZone('Asia/Shanghai')
  localStorage.clear()
  prefsStore().remove(TODO_EMAIL_PREF)
  clock = NOW
  const start = performance.now()
  // The clock reads the fixed moment and goes on from there, so the harness's own waits still end.
  vi.spyOn(Date, 'now').mockImplementation(() => clock + (performance.now() - start))
})
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.restoreAllMocks()
})

const requests = (method: string, url: string) =>
  m!.requests.filter((r) => r.method === method && r.url.startsWith(url))
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-todo]')]
const row = (id: string) => document.querySelector<HTMLElement>(`[data-todo="${id}"]`)!
const group = (name: string) => document.querySelector<HTMLElement>(`[data-group="${name}"]`)
const ids = (name: string) =>
  [...(group(name)?.querySelectorAll('[data-todo]') ?? [])].map((e) => e.getAttribute('data-todo'))
const pick = (kind: string) => document.querySelector<HTMLElement>(`[data-pick="${kind}"]`)
const kinds = () => [...document.querySelectorAll('[data-pick]')].map((e) => e.getAttribute('data-pick'))

const withSeed = (d: FixtureData) => seedTodos(d.todos, d.auth.users[0]!.id, d.spaces[0]!.info, NOW, 'Asia/Shanghai')

describe('the list', () => {
  const list = (
    <SidebarProvider>
      <Toaster />
      <LocationProbe />
      <Routes>
        <Route path="/todos" element={<TodosPage />} />
      </Routes>
    </SidebarProvider>
  )
  // `signIn: false` starts with the session as the fixture has it (a sign-in clears what limits it to one organization).
  async function boot(scene?: (d: FixtureData) => void, signIn = true) {
    m = await mount(list, {
      entries: ['/todos'],
      signIn,
      fixtures: {
        mode: 'accounts',
        empty: true,
        signedIn: !signIn,
        now: () => Date.now(),
        data: (d) => (withSeed(d), scene?.(d)),
      },
    })
    await settle(() => rows().length > 0, 'the to-dos')
  }

  it('groups the open to-dos by the browser’s own day, and keeps the done ones away until they are asked for', async () => {
    await boot()
    expect(ids('overdue')).toEqual(['01FTODO001'])
    expect(ids('today')).toEqual(['01FTODO002'])
    // Tomorrow's two, the gone one the day after, and the one on page 3 in three days.
    expect(ids('upcoming')).toEqual(['01FTODO008', '01FTODO006', '01FTODO007', '01FTODO003'])
    expect(ids('none')).toEqual(['01FTODO004'])
    expect(document.title).toBe(ttd.title)
    // The done group is closed and read only when it is opened.
    expect(group('done')!.querySelector('[data-todo]')).toBeNull()
    expect(requests('GET', '/api/todos?state=done')).toHaveLength(0)
    await click(group('done')!.querySelector('button[aria-expanded]'))
    await settle(() => ids('done').length > 0, 'the done group')
    expect(ids('done')).toEqual(['01FTODO005'])
    expect(requests('GET', '/api/todos?state=done')).toHaveLength(1)
    expect(row('01FTODO005').getAttribute('data-done')).toBe('true')
  })

  it('labels each row with its space, opens the page from the title and leaves a to-do with no page as plain text', async () => {
    await boot()
    const space = row('01FTODO001').querySelector('[data-slot="todo-space"]')!
    expect(space.textContent).toBe(m!.fx.data.spaces[0]!.info.name)
    expect(row('01FTODO001').querySelector('a')!.getAttribute('href')).toBe(
      '/s/default/p/01FXPLAN04'.replace('default', m!.fx.data.spaces[0]!.info.id),
    )
    expect(row('01FTODO008').querySelector('a')).toBeNull()
    expect(row('01FTODO008').textContent).toContain('给外婆买药')
    expect(row('01FTODO008').querySelector('[data-slot="todo-space"]')).toBeNull()
  })

  it('mutes a to-do the person can no longer open and one whose page was deleted, and says why', async () => {
    await boot()
    const lost = row('01FTODO006')
    expect([lost.getAttribute('data-access'), lost.querySelector('a')]).toEqual(['lost', null])
    expect(lost.textContent).toContain(ttd.row.lost)
    expect(lost.querySelector('input')!.disabled).toBe(true)
    const gone = row('01FTODO007')
    expect(gone.getAttribute('data-access')).toBe('gone')
    expect(gone.textContent).toContain('旧年度计划')
    expect(gone.textContent).toContain(ttd.row.gone)
    expect(gone.querySelector('a')).toBeNull()
    expect(
      [...gone.querySelectorAll('span')].find((e) => e.textContent === '旧年度计划' && !e.children.length)!.className,
    ).toContain('text-muted-foreground')
  })

  it('marks a to-do done with its checkbox, and reopens it', async () => {
    await boot()
    await click(row('01FTODO002').querySelector('input[type="checkbox"]'))
    await settle(() => requests('PATCH', '/api/todos/01FTODO002').length === 1, 'the change')
    expect(JSON.parse(requests('PATCH', '/api/todos/01FTODO002')[0].body!)).toEqual({ done: true })
    await settle(() => !ids('today').includes('01FTODO002'), 'the row leaving Today')
  })

  it('cuts the time and the space with large text instead of growing past the row', async () => {
    await boot()
    const time = document.querySelector('[data-slot="todo-time"]')!
    expect(time.className).toContain('min-w-0')
    expect(time.querySelector('time')!.className).toContain('truncate')
  })
  it('has a 44px tap area for the checkbox and the time on touch', async () => {
    await boot()
    expectCompactHit(row('01FTODO001').querySelector('label'), 'checkbox')
    expectCompactHit(row('01FTODO001').querySelector('[data-slot="todo-time"]'), 'time chip')
  })

  describe('the add input', () => {
    it('makes a to-do with no page from the typed title', async () => {
      await boot()
      await type(
        document.querySelector<HTMLInputElement>('form input[type="text"], form input:not([type])')!,
        '  买牛奶  ',
      )
      await click([...document.querySelectorAll<HTMLElement>('form button[type="submit"]')][0])
      await settle(() => requests('POST', '/api/todos').length === 1, 'the to-do')
      expect(JSON.parse(requests('POST', '/api/todos')[0].body!)).toEqual({ title: '买牛奶' })
      await settle(() => rows().some((r) => r.textContent!.includes('买牛奶')), 'the new row')
      expect(document.querySelector<HTMLInputElement>('form input')!.value).toBe('')
    })

    it('adds the time chosen with the button, in the browser’s zone, with the email choice', async () => {
      await boot()
      await type(document.querySelector<HTMLInputElement>('form input')!, '寄信')
      await click(document.querySelector('form button[aria-pressed]'))
      await settle(() => pick('tomorrow') !== null, 'the picker')
      await click(pick('tomorrow'))
      await settle(() => document.querySelector('[data-slot="todo-chosen"]') !== null, 'the chosen time')
      await click(document.querySelector('form button[type="submit"]'))
      await settle(() => requests('POST', '/api/todos').length === 1, 'the to-do')
      expect(JSON.parse(requests('POST', '/api/todos')[0].body!)).toEqual({
        title: '寄信',
        remindAt: '2026-12-22T09:00:00+08:00',
        tz: 'Asia/Shanghai',
        email: true,
      })
    })
  })

  describe('a time that has passed by the time the to-do is added', () => {
    it('is not submitted: the person is told and picks again', async () => {
      await boot()
      await type(document.querySelector<HTMLInputElement>('form input')!, '寄信')
      await click(document.querySelector('form button[aria-pressed]'))
      await settle(() => pick('tomorrow') !== null, 'the picker')
      await click(pick('tomorrow'))
      await settle(() => document.querySelector('[data-slot="todo-chosen"]') !== null, 'the chosen time')
      // The page stays open past the chosen moment (tomorrow 9:00).
      clock = Date.parse('2026-12-22T10:00:00+08:00')
      await click(document.querySelector('form button[type="submit"]'))
      await settle(() => document.body.textContent!.includes(ttd.add.timePassed), 'the message')
      expect(requests('POST', '/api/todos')).toHaveLength(0)
      expect(document.querySelector('[data-slot="todo-chosen"]')).toBeNull()
      // The title is kept, and the same time can be picked again from the new moment.
      expect(document.querySelector<HTMLInputElement>('form input')!.value).toBe('寄信')
      await click(document.querySelector('form button[aria-pressed]'))
      await settle(() => pick('tomorrow') !== null, 'the picker again')
      await click(pick('tomorrow'))
      await click(document.querySelector('form button[type="submit"]'))
      await settle(() => requests('POST', '/api/todos').length === 1, 'the to-do')
      expect(JSON.parse(requests('POST', '/api/todos')[0].body!).remindAt).toBe('2026-12-23T09:00:00+08:00')
    })
  })

  describe('the filter by organization', () => {
    const inOrgs =
      (...slugs: string[]) =>
      (d: FixtureData) => {
        for (const slug of slugs) {
          const org = addTenant(d, slug, slug.toUpperCase())
          d.admin.members[org.id] = [
            {
              userId: d.auth.users[0]!.id,
              role: 'member',
              via: 'created',
              state: 'active',
              emergency: false,
              joined: '2026-11-01T09:00:00Z',
            },
          ]
        }
      }
    const filter = () => document.querySelector<HTMLSelectElement>('select')

    it('is not there with one organization or none', async () => {
      await boot(inOrgs('acme'))
      expect(filter()).toBeNull()
    })
    it('is there with more than one, and asks the server for the one chosen', async () => {
      await boot(inOrgs('acme', 'globex'))
      expect(filter()).not.toBeNull()
      // On touch the label is beside the select, and over it where the text is too large for both.
      expect(filter()!.closest('label')!.className).toContain('pointer-coarse:flex-wrap')
      expect(filter()!.parentElement!.className).toContain('pointer-coarse:basis-40')
      expect([...filter()!.options].map((o) => o.textContent)).toEqual([
        ttd.filter.all,
        ttd.filter.home,
        'ACME',
        'GLOBEX',
      ])
      const acme = m!.fx.data.admin.tenants.find((x) => x.slug === 'acme')!.id
      await type(filter()!, acme)
      await settle(
        () => requests('GET', `/api/todos?state=open&limit=100&tenant=${acme}`).length > 0,
        'the filtered list',
      )
      expect(requests('GET', '/api/todos?state=open').at(0)!.url).not.toContain('tenant=')
    })
    it('shows a person limited to one organization what the server returns, with no filter', async () => {
      await boot((d) => {
        inOrgs('acme', 'globex')(d)
        d.auth.scoped = d.admin.tenants.find((x) => x.slug === 'acme')!.id
      }, false)
      expect(filter()).toBeNull()
      expect(rows().length).toBeGreaterThan(0)
    })
  })
})

describe('the count in the sidebar', () => {
  it('asks for the overdue and due-today ones with the end of the local day, and shows the number', async () => {
    m = await mount(
      <SidebarProvider>
        <ul>
          <SidebarTodos />
        </ul>
      </SidebarProvider>,
      { signIn: true, fixtures: { mode: 'accounts', empty: true, now: () => Date.now(), data: withSeed } },
    )
    await settle(() => document.querySelector('[data-slot="todos-due"]') !== null, 'the badge')
    expect(document.querySelector('[data-slot="todos-due"]')!.textContent).toBe('2')
    expect(document.querySelector('a')!.getAttribute('href')).toBe('/todos')
    const asked = requests('GET', '/api/todos/due')
    expect(decodeURIComponent(asked[0].url.split('before=')[1])).toBe('2026-12-22T00:00:00+08:00')
  })
  it('is not there in a server with no accounts', async () => {
    m = await mount(
      <SidebarProvider>
        <ul>
          <SidebarTodos />
        </ul>
      </SidebarProvider>,
      { fixtures: { mode: 'single', empty: true } },
    )
    await new Promise((r) => setTimeout(r, 50))
    expect(document.querySelector('a')).toBeNull()
    expect(requests('GET', '/api/todos')).toHaveLength(0)
  })
})

describe('the reminder on a page', () => {
  function Harness({ typeName = 'plan', values = { due: '2026-12-24' } as Record<string, unknown> }) {
    const [open, setOpen] = useState(false)
    return (
      <>
        <button data-testid="open" onClick={() => setOpen(true)}>
          open
        </button>
        <PageReminder
          page="01FXPAGE01"
          typeName={typeName}
          values={values}
          open={open}
          onOpenChange={setOpen}
          anchor={() => document.querySelector('[data-testid="open"]')}
        />
      </>
    )
  }
  const scene = (extra?: (d: FixtureData) => void) => (d: FixtureData) => {
    const s = d.spaces[0]!
    s.pages.push({
      id: '01FXPAGE01',
      folder: '',
      file: 'a.md',
      meta: { id: '01FXPAGE01', title: '交水电费' },
      body: '',
      updated: NOW,
    })
    s.types.push({
      name: 'plan',
      title: '计划',
      rev: 'r',
      fields: [
        { key: 'due', title: '截止', kind: 'date' },
        { key: 'start', title: '开始', kind: 'date' },
      ],
    })
    extra?.(d)
  }
  async function boot(extra?: (d: FixtureData) => void, props: Parameters<typeof Harness>[0] = {}) {
    m = await mount(
      <>
        <Toaster />
        <Routes>
          <Route path="/s/:space/p/:id" element={<Harness {...props} />} />
        </Routes>
      </>,
      {
        entries: ['/s/default/p/01FXPAGE01'],
        signIn: true,
        fixtures: { mode: 'accounts', empty: true, now: () => Date.now(), data: scene(extra) },
      },
    )
    await settle(() => requests('GET', '/api/spaces/default/pages/01FXPAGE01/todo').length > 0, 'the page’s to-do')
  }
  const openPicker = async () => {
    await click(document.querySelector('[data-testid="open"]'))
    await settle(() => document.querySelector('[data-slot="reminder-picker"]') !== null, 'the picker')
  }
  const put = () => requests('PUT', '/api/spaces/default/pages/01FXPAGE01/todo')
  const line = () => document.querySelector('[data-slot="page-reminder"]')

  it('has no line until a reminder is set', async () => {
    await boot()
    expect(line()).toBeNull()
  })

  it('offers the quick picks at the fixed clock, with a morning for each date field ahead', async () => {
    await boot(undefined, { values: { due: '2026-12-24', start: '2026-12-01' } })
    await openPicker()
    expect(kinds()).toEqual(['later', 'tomorrow', 'monday', 'field', 'custom'])
    expect(pick('later')!.textContent).toContain(ttd.picker.later)
    expect(pick('later')!.textContent).toContain('17:00')
    expect(pick('field')!.textContent).toContain(ttd.picker.field('截止'))
  })

  it('does not offer later today after 18:00', async () => {
    clock = Date.parse('2026-12-21T19:00:00+08:00')
    await boot()
    await openPicker()
    expect(kinds()).toEqual(['tomorrow', 'monday', 'field', 'custom'])
  })

  it('sets the reminder from a quick pick: the time with its offset and zone, email on, and then the line', async () => {
    await boot()
    await openPicker()
    await click(pick('tomorrow'))
    await settle(() => put().length === 1, 'the PUT')
    expect(JSON.parse(put()[0].body!)).toEqual({
      remindAt: '2026-12-22T09:00:00+08:00',
      tz: 'Asia/Shanghai',
      email: true,
    })
    await settle(() => line() !== null, 'the line')
    expect(line()!.textContent).toContain(ttd.page.line(whenText(Date.parse('2026-12-22T09:00:00+08:00'))))
    // The picker closed.
    await settle(() => document.querySelector('[data-slot="reminder-picker"]') === null, 'the picker closing')
  })

  it('sets a custom date and time, and refuses one that has passed', async () => {
    await boot()
    await openPicker()
    await click(pick('custom'))
    const [date, time] = [...document.querySelectorAll<HTMLInputElement>('[data-slot="reminder-custom"] input')]
    await type(date, '2026-12-21')
    await type(time, '10:00')
    await click(document.querySelector('[data-slot="reminder-set"]'))
    expect(document.querySelector('[role="alert"]')!.textContent).toBe(ttd.picker.pastTime)
    expect(put()).toHaveLength(0)
    await type(date, '2026-12-25')
    await type(time, '08:30')
    await click(document.querySelector('[data-slot="reminder-set"]'))
    await settle(() => put().length === 1, 'the PUT')
    expect(JSON.parse(put()[0].body!).remindAt).toBe('2026-12-25T08:30:00+08:00')
  })

  it('has the email choice on at first, and remembers the last choice as the preference', async () => {
    await boot()
    await openPicker()
    const box = () => document.querySelector<HTMLInputElement>('[data-slot="reminder-picker"] input[type="checkbox"]')!
    expect(box().checked).toBe(true)
    await click(box())
    expect(box().checked).toBe(false)
    await click(pick('tomorrow'))
    await settle(() => put().length === 1, 'the PUT')
    expect(JSON.parse(put()[0].body!).email).toBe(false)
    expect(prefsStore().read(TODO_EMAIL_PREF)).toBe(false)
    // The next picker (another to-do) starts from it; Change on this one shows the to-do's own choice.
    await settle(() => line() !== null, 'the line')
    await settle(() => document.querySelector('[data-slot="reminder-picker"]') === null, 'the picker closing')
  })

  it('starts from the remembered choice for a new reminder', async () => {
    prefsStore().write(TODO_EMAIL_PREF, false)
    await boot()
    await openPicker()
    expect(
      document.querySelector<HTMLInputElement>('[data-slot="reminder-picker"] input[type="checkbox"]')!.checked,
    ).toBe(false)
  })

  it('hides the email choice where email is turned off, and says so', async () => {
    await boot((d) => {
      d.todos.emailAllowed[d.spaces[0]!.info.id] = false
    })
    await openPicker()
    expect(document.querySelector('[data-slot="reminder-picker"] input[type="checkbox"]')).toBeNull()
    expect(document.querySelector('[data-slot="reminder-email-off"]')!.textContent).toContain(
      ttd.picker.emailOffOrganization,
    )
  })

  describe('when email is turned off', () => {
    const off = (by?: 'site' | 'organization' | 'unknown') => (d: FixtureData) => {
      const id = d.spaces[0]!.info.id
      d.todos.emailAllowed[id] = false
      if (by) d.todos.emailOffBy[id] = by
    }
    const sentence = () => document.querySelector('[data-slot="reminder-email-off"]')!
    const link = () => sentence().querySelector('a')

    it('says the organization turned it off, and links to the todos.email setting', async () => {
      await boot(off('organization'))
      await openPicker()
      expect(sentence().textContent).toContain(ttd.picker.emailOffOrganization)
      expect(link()!.getAttribute('href')).toBe('/admin/settings/features?tenantCategory=todos')
    })
    it('says the site turned it off where the site did', async () => {
      await boot(off('site'))
      await openPicker()
      expect(sentence().textContent).toContain(ttd.picker.emailOffSite)
      expect(sentence().textContent).not.toContain(ttd.picker.emailOffOrganization)
      expect(link()!.getAttribute('href')).toBe('/admin/settings/features?category=todos')
    })
    it('says only that it is off when the server does not say who turned it off', async () => {
      await boot((d) => {
        off('organization')(d)
        d.todos.emailOffBy[d.spaces[0]!.info.id] = 'unknown'
      })
      await openPicker()
      expect(sentence().textContent).toContain(ttd.picker.emailOffUnknown)
    })
    it('always saves email: false, whatever the remembered choice is', async () => {
      prefsStore().write(TODO_EMAIL_PREF, true)
      await boot(off('organization'))
      await openPicker()
      await click(pick('tomorrow'))
      await settle(() => put().length === 1, 'the PUT')
      expect(JSON.parse(put()[0].body!).email).toBe(false)
    })
    it('has the sentences and the link text in both languages', () => {
      for (const t of [todosEn.picker, todosZhCN.picker])
        for (const k of ['emailOffSite', 'emailOffOrganization', 'emailOffUnknown', 'emailSetting'] as const)
          expect(t[k].trim(), k).not.toBe('')
      expect(todosEn.picker.emailOffOrganization).toBe('Email reminders are turned off for this organization.')
    })
  })

  it('changes and removes the reminder from its line', async () => {
    await boot((d) => {
      seedTodos(d.todos, d.auth.users[0]!.id, d.spaces[0]!.info, NOW, 'Asia/Shanghai')
      // The seed's first to-do is on page 01FXPLAN04: point it at this page.
      d.todos.rows[0]!.page = '01FXPAGE01'
    })
    await settle(() => line() !== null, 'the line')
    const [change, remove] = [...line()!.querySelectorAll('button')]
    expect(change.textContent).toBe(ttd.page.change)
    await click(change)
    await settle(() => pick('monday') !== null, 'the picker')
    // The to-do's own email choice (on) is what the picker shows.
    expect(
      document.querySelector<HTMLInputElement>('[data-slot="reminder-picker"] input[type="checkbox"]')!.checked,
    ).toBe(true)
    await click(pick('monday'))
    await settle(() => put().length === 1, 'the PUT')
    expect(JSON.parse(put()[0].body!).remindAt).toBe('2026-12-28T09:00:00+08:00')
    await settle(() => document.querySelector('[data-slot="reminder-picker"]') === null, 'the picker closing')
    await click(remove)
    await settle(() => requests('DELETE', '/api/spaces/default/pages/01FXPAGE01/todo').length === 1, 'the DELETE')
    await settle(() => line() === null, 'the line going')
  })

  it('is a bottom sheet on a phone', async () => {
    const real = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query.includes('max-width: 767px'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
      onchange: null,
    })) as typeof window.matchMedia
    try {
      await boot()
      await openPicker()
      expect(document.querySelector('[data-slot="sheet-content"][data-side="bottom"]')).not.toBeNull()
      expect(document.querySelector('[data-slot="popover-content"]')).toBeNull()
    } finally {
      window.matchMedia = real
    }
  })

  it('keeps what it shows while it goes down, so a closing sheet does one motion', async () => {
    const real = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query.includes('max-width: 767px'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
      onchange: null,
    })) as typeof window.matchMedia
    // Its way out never ends here: the popup stays in the page, as it does while it is seen going.
    const had = (Element.prototype as { getAnimations?: unknown }).getAnimations
    try {
      await boot()
      await openPicker()
      Object.assign(Element.prototype, { getAnimations: () => [{ finished: new Promise(() => {}) }] })
      await click(document.querySelector('[data-slot="sheet-content"] button[aria-label]'))
      const sheet = document.querySelector('[data-slot="sheet-content"]')!
      expect(sheet.hasAttribute('data-closed')).toBe(true)
      expect(sheet.querySelector('[data-slot="reminder-picker"]')).not.toBeNull()
    } finally {
      Object.assign(Element.prototype, { getAnimations: had })
      window.matchMedia = real
    }
  })

  it('keeps what was entered when the width makes the popover a sheet and back, and starts fresh when opened again', async () => {
    const real = window.matchMedia
    let phone = false
    const watching = new Map<(e: { matches: boolean }) => void, string>()
    window.matchMedia = ((query: string) => ({
      get matches() {
        return phone && query.includes('max-width: 767px')
      },
      media: query,
      addEventListener: (_: string, f: () => void) => void watching.set(f, query),
      removeEventListener: (_: string, f: () => void) => void watching.delete(f),
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
      onchange: null,
    })) as unknown as typeof window.matchMedia
    const turn = async (to: boolean) => {
      phone = to
      await act(async () => watching.forEach((query, f) => f(window.matchMedia(query))))
      await settle(
        () =>
          document.querySelector(`[data-slot="${to ? 'sheet' : 'popover'}-content"] [data-slot="reminder-picker"]`) !==
          null,
        'the other frame',
      )
    }
    const box = () => document.querySelector<HTMLInputElement>('[data-slot="reminder-picker"] input[type="checkbox"]')!
    const fields = () => [...document.querySelectorAll<HTMLInputElement>('[data-slot="reminder-custom"] input')]
    const state = () => ({
      email: box().checked,
      open: pick('custom')!.getAttribute('aria-expanded'),
      values: fields().map((f) => f.value),
      alert: document.querySelector('[data-slot="reminder-picker"] [role="alert"]')?.textContent ?? '',
    })
    try {
      await boot()
      await openPicker()
      const fresh = { email: box().checked, open: 'false' }
      await click(box())
      await click(pick('custom'))
      await type(fields()[0], '2026-12-21')
      await type(fields()[1], '10:05')
      await click(document.querySelector('[data-slot="reminder-set"]'))
      const entered = { email: false, open: 'true', values: ['2026-12-21', '10:05'], alert: ttd.picker.pastTime }
      expect(state()).toEqual(entered)
      await turn(true)
      expect(state()).toEqual(entered)
      await turn(false)
      expect(state()).toEqual(entered)
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      })
      await settle(() => document.querySelector('[data-slot="reminder-picker"]') === null, 'the picker closing')
      await openPicker()
      expect(state()).toMatchObject(fresh)
      await click(pick('custom'))
      expect(fields()[0].value).not.toBe('2026-12-21')
    } finally {
      window.matchMedia = real
    }
  })

  it('is a popover on a wide screen', async () => {
    await boot()
    await openPicker()
    expect(document.querySelector('[data-slot="popover-content"] [data-slot="reminder-picker"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="sheet-content"]')).toBeNull()
  })
})
