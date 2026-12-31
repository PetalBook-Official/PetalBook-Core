// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { announcement, sentAnnouncement, type AnnouncementRec } from '@/api/fixtures/data/announcements'
import { reverifyData } from '@/api/fixtures/routes/reverify'
import type { FixtureData } from '@/api/fixtures/data/model'
import type { AnnouncementConditions } from '@/api/announcements'
import { Announcements } from '@/components/announcements/Announcements'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tan } from '@/i18n/announcements'
import { tt } from '@/i18n/tenants'
import { forgetKept } from '@/lib/kept'
import { mayLeave } from '@/lib/leaving'
import { click, installDomShims, mount, press, settle, type, type FxMounted } from '@/testing/harness'
import { answer, question } from '@/testing/question'
import { AdminGate } from '../AdminGate'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  // The messages of one test are not the next one's.
  toast.dismiss()
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
    {/* What asks about unsaved drafts stands above every page (App). */}
    <Announcements />
  </SidebarProvider>
)

const draft = (patch: Partial<AnnouncementRec> = {}) =>
  announcement({
    id: 'an_D',
    kind: 'warning',
    lang: 'zh-CN',
    texts: { 'zh-CN': { title: '周六维护', body: '暂停两小时。[状态](https://status.example.com)' } },
    ...patch,
  })

async function open(path: string, scene: AnnouncementRec[], more?: (d: FixtureData) => void) {
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        d.announcements.push(...scene)
        d.auth.users.push({ ...d.auth.users[0], id: '01FXDAVE01', username: 'dave', name: '戴夫', siteAdmin: false })
        more?.(d)
      },
    },
    entries: () => [path],
  })
}
const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s)
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-slot="announcement-row"]')]
const calls = (method: string, part: string) => m!.requests.filter((r) => r.method === method && r.url.includes(part))
const sendDialog = () => $<HTMLElement>('[data-slot="announcement-send"]')
const dialogOf = () => sendDialog()?.closest<HTMLElement>('[role="dialog"]')
const submit = () => dialogOf()!.querySelector<HTMLButtonElement>('button[type="submit"]')!
const count = () => dialogOf()!.querySelector<HTMLInputElement>('input')
const opened = () => settle(() => $('[data-slot="announcement-send-open"]') !== null, 'the editor')
const title = () => $<HTMLTextAreaElement>('[data-slot="announcement-page"] textarea')!
const state = () => $('[data-slot="announcement-save-state"]')!.dataset.state
const saved = () => settle(() => state() === 'saved', 'saved')
const the = () => m!.fx.data.announcements[0]!
const puts = () => calls('PUT', '/api/admin/announcements/an_D')
const button = (words: string, within: ParentNode = document) =>
  [...within.querySelectorAll('button')].find((b) => b.textContent === words)
const segment = (value: string) => $<HTMLButtonElement>(`[role="radio"][data-value="${value}"]`)!
async function openSend() {
  await click($('[data-slot="announcement-send-open"]'))
  await settle(() => dialogOf()?.querySelector('[data-slot="announcement-reach"]') != null, 'the summary')
}
const platform = (p: 'ios' | 'android', below = '1.4.0'): AnnouncementConditions => ({
  platforms: [{ platform: p, from: '', below }],
  role: '',
  langs: [],
})

// Room for the settings beside the text (jsdom has no layout: every query of a width is answered here).
const wide = () => {
  const was = window.matchMedia
  vi.spyOn(window, 'matchMedia').mockImplementation((q) =>
    q === '(min-width: 1100px)'
      ? { ...was.call(window, q), matches: true, addEventListener() {}, removeEventListener() {} }
      : was.call(window, q),
  )
}
afterEach(() => void vi.restoreAllMocks())

describe('the list of announcements', () => {
  it('has those shown now first, 50 at a time, with who, reads and the days left', async () => {
    const many = Array.from({ length: 100 }, (_, i) => ({
      ...sentAnnouncement(`an_${i}`, 'warning', [`公告 ${i} ${'很长的标题'.repeat(12)}`, '正文'], ['x', 'y']),
      reach: { people: 40, devices: 60 },
      read: ['a', 'b'],
      conditions: platform('android'),
    }))
    await open('/admin/announcements', [...many, draft()])
    await settle(() => rows().length > 0, 'the list')
    expect(rows()).toHaveLength(50)
    expect(segment('showing').textContent).toBe(`${tan.list.showing} 100`)
    const text = rows()[0]!.textContent
    expect(text).toContain(tan.list.reads(2, 40))
    expect(text).toContain(tan.list.daysLeft(7))
    expect(text).toContain(tan.who.below('1.4.0'))
    await click($('[data-slot="announcements-more"]'))
    await settle(() => rows().length === 100, 'the rest')
    await click(segment('draft'))
    await settle(() => rows().length === 1 && rows()[0]!.dataset.state === 'draft', 'the drafts')
  })

  it('says the reads alone when more have read it than it reached when it was sent', async () => {
    const sent = sentAnnouncement('an_S', 'warning', ['a', 'b'], ['a', 'b'])
    await open('/admin/announcements', [{ ...sent, reach: { people: 1, devices: 1 }, read: ['a', 'b', 'c'] }])
    await settle(() => rows().length > 0, 'the list')
    expect(rows()[0]!.textContent).toContain(tan.list.readsAlone(3))
  })

  it('makes a draft from the menu and opens it: phones below the newest version for an update', async () => {
    await open('/admin/announcements', [], (d) => {
      d.announcing.crowd.push(
        { lang: 'zh-CN', orgAdmin: false, devices: [{ platform: 'android', version: '1.3.0' }] },
        { lang: 'zh-CN', orgAdmin: false, devices: [{ platform: 'android', version: '1.4.0' }] },
        { lang: 'zh-CN', orgAdmin: false, devices: [{ platform: 'ios', version: '1.4.0' }] },
      )
    })
    await settle(() => $('[data-slot="announcement-new"]') !== null, 'the button')
    await click($('[data-slot="announcement-new"]'))
    await settle(() => $('[data-template="update"]') !== null, 'the menu')
    await click($('[data-template="update"]'))
    await opened()
    expect(the()).toMatchObject({ kind: 'warning', conditions: platform('android') })
    expect(title().value).toBe(tan.templates.update.title)
  })

  it('copies an earlier one', async () => {
    await open('/admin/announcements', [sentAnnouncement('an_S', 'warning', ['周六维护', '正文'], ['x', 'y'])])
    await settle(() => $('[data-slot="announcement-new"]') !== null, 'the button')
    await click($('[data-slot="announcement-new"]'))
    await settle(() => $('[data-template="copy"]') !== null, 'the menu')
    await click($('[data-template="copy"]'))
    await settle(() => $('[data-copy="an_S"]') !== null, 'the earlier ones')
    await click($('[data-copy="an_S"]'))
    await opened()
    expect(m!.fx.data.announcements).toHaveLength(2)
    expect(title().value).toMatch(/周六维护|x/)
  })
})

describe('writing an announcement', () => {
  it('saves by itself, and what was typed just before leaving too', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    await type(title(), '周日维护')
    expect(state()).toBe('saving')
    await saved()
    expect(the().texts['zh-CN']!.title).toBe('周日维护')
    expect(puts()).toHaveLength(1)
    await type(title(), '周一维护')
    await click($(`[aria-label="${tan.editor.back}"]`))
    await settle(() => the().texts['zh-CN']!.title === '周一维护', 'saved on the way out')
  })

  it('keeps what was typed when someone else saved it, until the person chooses', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    const conflict = () => $('[data-slot="announcement-conflict"]')
    Object.assign(the(), { rev: 2 }).texts['zh-CN']!.title = '别人的标题'
    await type(title(), '我的标题')
    await settle(() => state() === 'conflict', 'the message')
    expect(title().value).toBe('我的标题')
    expect(the().texts['zh-CN']!.title).toBe('别人的标题')
    await click(button(tan.editor.keepMine, conflict()!))
    await saved()
    expect(the().texts['zh-CN']!.title).toBe('我的标题')
    the().rev += 1
    the().texts['zh-CN']!.title = '又是别人的'
    await type(title(), '再改')
    await settle(() => state() === 'conflict', 'the message again')
    await click(button(tan.editor.takeTheirs, conflict()!))
    await settle(() => title().value === '又是别人的', 'theirs')
    expect(state()).toBe('saved')
  })

  it('says so when it could not be saved, and saves at the next press', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    const real = window.fetch
    let down = true
    window.fetch = (input, init) =>
      down && init?.method === 'PUT' ? Promise.reject(new TypeError('offline')) : real(input, init)
    try {
      await type(title(), '周日维护')
      await settle(() => state() === 'failed', 'the message')
      down = false
      await click(button(tan.editor.retry))
      await saved()
    } finally {
      window.fetch = real
    }
    expect(the().texts['zh-CN']!.title).toBe('周日维护')
  })

  it('changes the level with its bar and days, except those the person set', async () => {
    wide()
    await open('/admin/announcements/an_D', [draft({ kind: 'general', bar: false })])
    await opened()
    const days = () => $('[data-slot="announcement-days"]')
    await click(segment('urgent'))
    expect(days()!.textContent).toBe(tan.editor.days(30))
    expect($('[data-slot="announcement-bar-switch"]')).toBeNull()
    await click(segment('warning'))
    expect(days()!.textContent).toBe(tan.editor.days(7))
    await click(days())
    await settle(() => $('[data-pick="14"]') !== null, 'the days')
    await click($('[data-pick="14"]'))
    await click(segment('urgent'))
    await saved()
    expect(the()).toMatchObject({ kind: 'urgent', color: 'red', bar: true, barDays: 14 })
  })

  it('chooses the level by the arrow keys, each named with its icon', async () => {
    await open('/admin/announcements/an_D', [draft({ kind: 'general' })])
    await opened()
    expect(segment('general').textContent).toBe(tan.kinds.general)
    expect(segment('general').querySelector('svg')).not.toBeNull()
    await act(async () => {
      segment('general').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    expect(segment('warning').getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(segment('warning'))
  })

  it('chooses who sees it: a platform with a version in use, or one that is typed once it is one', async () => {
    wide()
    await open('/admin/announcements/an_D', [draft()], (d) => {
      for (const version of ['1.3.0', '1.3.0', '1.4.0'])
        d.announcing.crowd.push({ lang: 'zh-CN', orgAdmin: true, devices: [{ platform: 'android', version }] })
    })
    await opened()
    const add = async (what: string) => {
      await click($('[data-slot="announcement-add-condition"]'))
      await settle(() => $(`[data-add="${what}"]`) !== null, 'the menu')
      await click($(`[data-add="${what}"]`))
    }
    await add('android')
    await settle(() => $('[data-pick="1.4.0"]') !== null, 'the versions, opened by themselves')
    expect($('[data-pick="1.4.0"]')!.textContent).toContain(tan.version.devices(2))
    await click($('[data-pick="1.4.0"]'))
    await saved()
    expect(the().conditions).toEqual(platform('android'))
    await settle(() => $('[data-slot="announcement-count"]')?.textContent === tan.who.people(2, true), 'the count')
    await click($('[data-slot="announcement-version"]'))
    await settle(() => $('[data-pick-type]') !== null, 'the versions')
    await click($('[data-pick-type]'))
    const field = () => $<HTMLInputElement>('[data-slot="pick-type"] input')!
    await type(field(), '1.5 beta')
    await click(button(tan.version.done))
    expect($('[data-slot="pick-type"] [role="alert"]')!.textContent).toBe(tan.version.invalid)
    await type(field(), '1.5.0')
    await click(button(tan.version.done))
    await add('org_admin')
    await saved()
    expect(the().conditions).toEqual({ ...platform('android', '1.5.0'), role: 'org_admin' })
    await click($(`[aria-label="${tan.who.remove(`${tan.who.role} ${tan.who.orgAdmin}`)}"]`))
    await saved()
    expect(the().conditions!.role).toBe('')
  })

  it('shows it to its writer alone, saved first', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    await type(title(), '周日维护')
    await click($('[data-slot="announcement-show-me"]'))
    await settle(() => m!.fx.data.announcing.shown.length === 1, 'shown')
    expect(m!.fx.data.announcing.shown[0]!.text.title).toBe('周日维护')
    expect(the().state).toBe('draft')
  })
})

describe('a draft that could not be saved', () => {
  // Its saves do not arrive until `down` is false.
  const cut = () => {
    const real = window.fetch
    const line = { down: true, end: () => void (window.fetch = real) }
    window.fetch = (input, init) =>
      line.down && init?.method === 'PUT' ? Promise.reject(new TypeError('offline')) : real(input, init)
    return line
  }
  const back = () => act(async () => void window.dispatchEvent(new Event('online')))
  const words = () => the().texts['zh-CN']!.title
  // Whether closing the app now asks first.
  const asksOnClose = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  const toasts = () => [...document.querySelectorAll<HTMLElement>('[data-sonner-toast]')]
  const leave = async () => {
    await click($(`[aria-label="${tan.editor.back}"]`))
    await settle(() => $('[data-slot="announcements-panel"]') !== null, 'the list')
  }

  it('is saved by itself when the connection is back', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    const line = cut()
    try {
      await type(title(), '断网时写的')
      await settle(() => state() === 'failed', 'the message')
      line.down = false
      await back()
      await settle(() => words() === '断网时写的' && state() === 'saved', 'saved')
    } finally {
      line.end()
    }
  })

  it('after its page was left: the list says so, closing asks, and it is saved when the connection is back', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    expect(asksOnClose()).toBe(false)
    const line = cut()
    try {
      await type(title(), '重要的一句')
      await leave()
      await settle(() => toasts().some((x) => x.textContent!.includes(tan.editor.leftWaiting)), 'the message')
      await settle(() => rows().length === 1 && rows()[0]!.textContent!.includes(tan.editor.unsaved), 'the mark')
      expect(asksOnClose()).toBe(true)
      line.down = false
      await back()
      await settle(() => words() === '重要的一句', 'saved')
      await settle(() => !rows()[0]!.textContent!.includes(tan.editor.unsaved), 'no mark')
      expect(asksOnClose()).toBe(false)
    } finally {
      line.end()
    }
  })

  it('is asked about when the person signs out, and is not the next person’s', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    const line = cut()
    const q = { title: tt.settings.leaveUnsaved.title(1) }
    try {
      await type(title(), '重要的一句')
      await leave()
      // The app's own question, answered "keep editing".
      let may: Promise<boolean>
      await act(async () => void (may = mayLeave()))
      await answer(q, 'keep')
      expect(await may!).toBe(false)
      await act(async () => forgetKept())
      line.down = false
      await back()
      expect(asksOnClose()).toBe(false)
      expect(await mayLeave()).toBe(true)
      expect(words()).toBe('周六维护')
    } finally {
      line.end()
    }
  })

  it('is deleted without a question about its changes', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    const line = cut()
    try {
      await type(title(), '周日维护')
      await settle(() => state() === 'failed', 'the message')
      await click($(`[aria-label="${tan.editor.more}"]`))
      await settle(() => $('[role="menu"]') !== null, 'the menu')
      await click([...document.querySelectorAll('[role="menuitem"]')].find((x) => x.textContent === tan.editor.remove))
      await settle(() => $('[role="alertdialog"]') !== null, 'the question')
      await click(button(tan.editor.removeConfirm, $('[role="alertdialog"]')!))
      await settle(() => $('[data-slot="announcements-panel"]') !== null, 'the list')
      expect(asksOnClose()).toBe(false)
      expect(await mayLeave()).toBe(true)
      expect(question()).toBeNull()
      expect(toasts().map((x) => x.textContent)).toEqual([tan.editor.removed])
    } finally {
      line.end()
    }
  })

  it('says why it is not sent or shown, with another try that goes on', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    const line = cut()
    try {
      await type(title(), '周日维护')
      await settle(() => state() === 'failed', 'the message')
      await click($('[data-slot="announcement-show-me"]'))
      await settle(() => toasts().length === 1, 'the message')
      await click($('[data-slot="announcement-send-open"]'))
      await settle(() => toasts().some((x) => x.textContent!.includes(tan.editor.notSaved)), 'the message')
      expect(toasts()).toHaveLength(1)
      expect(sendDialog()).toBeNull()
      line.down = false
      await act(async () => toasts()[0]!.querySelector<HTMLElement>('button[data-action]')!.click())
      await settle(() => sendDialog() !== null, 'the summary')
      expect(words()).toBe('周日维护')
    } finally {
      line.end()
    }
  })

  it('says that a version is to be chosen first, and brings the choice into view', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    Object.assign(the(), { rev: 2 })
    await type(title(), '我的标题')
    await settle(() => state() === 'conflict', 'the conflict')
    const seen = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {})
    await click($('[data-slot="announcement-send-open"]'))
    await settle(() => toasts().some((x) => x.textContent!.includes(tan.editor.chooseFirst)), 'the message')
    expect(seen.mock.contexts).toContain($('[data-slot="announcement-conflict"]'))
    expect(sendDialog()).toBeNull()
  })

  it('sends what may have arrived as it was, so that its own save is no conflict', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    const real = window.fetch
    let lose = true
    // The save is made, and its answer never comes.
    window.fetch = async (input, init) => {
      const answer = await real(input, init)
      if (lose && init?.method === 'PUT') throw new TypeError('offline')
      return answer
    }
    try {
      await type(title(), '第一次')
      await settle(() => state() === 'failed', 'the message')
      lose = false
      await type(title(), '第二次')
      await settle(() => state() !== 'failed' && state() !== 'saving', 'the end')
      expect([state(), words()]).toEqual(['saved', '第二次'])
    } finally {
      window.fetch = real
    }
  })
})

describe('what cannot be sent', () => {
  it('is said of a language with only a title, beside it and by the server', async () => {
    wide()
    const texts = { ...draft().texts, 'en-US': { title: 'Maintenance', body: '' } }
    await open('/admin/announcements/an_D', [draft({ texts })])
    await opened()
    expect($('[data-slot="announcement-fallback"]')!.textContent).toBe(tan.editor.incomplete('English'))
    await click($('[data-slot="announcement-send-open"]'))
    await settle(() => $('[data-slot="announcement-problems"]') !== null, 'what is missing')
    expect(submit().disabled).toBe(true)
  })

  it('is said of a range of versions that holds none', async () => {
    wide()
    const conditions: AnnouncementConditions = {
      platforms: [{ platform: 'android', from: '1.4.0', below: '1.3.0' }],
      role: '',
      langs: [],
    }
    await open('/admin/announcements/an_D', [draft({ conditions })])
    await opened()
    expect($('[data-slot="announcement-sentence"]')!.textContent).toBe(tan.version.nobody(tan.who.platforms.android))
  })

  it('does not take a version typed for one draft into another', async () => {
    wide()
    await open('/admin/announcements/an_D', [
      draft({ conditions: platform('android') }),
      draft({ id: 'an_E', conditions: platform('android') }),
    ])
    await opened()
    const field = async () => {
      await click($('[data-slot="announcement-version"]'))
      await settle(() => $('[data-pick-type]') !== null, 'the versions')
      await click($('[data-pick-type]'))
      return $<HTMLInputElement>('[data-slot="pick-type"] input')!
    }
    await type(await field(), '1.2.9')
    await press(document.activeElement!, 'Escape')
    await settle(() => $('[data-slot="pick-type"]') === null, 'closed')
    await click($(`[aria-label="${tan.editor.back}"]`))
    await settle(() => rows().length === 2, 'the list')
    await click($('[data-announcement="an_E"] a'))
    await opened()
    expect((await field()).value).toBe('')
  })
})

describe('sending an announcement', () => {
  it('asks once, without a number to type, and names who and where its links lead', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    await openSend()
    expect(JSON.parse(calls('POST', '/api/admin/confirm')[0]!.body!)).toEqual({
      action: 'send_announcement',
      announcement: 'an_D',
      rev: 1,
    })
    expect(count()).toBeNull()
    expect(dialogOf()!.textContent).toContain(tan.who.everyone)
    expect($('[data-slot="announcement-hosts"]')!.textContent).toContain('status.example.com')
    await click(submit())
    await settle(() => the().state === 'live' && $('[data-fact="reads"]') !== null, 'the sent page')
  })

  it('has the number of people typed for an urgent one to everyone', async () => {
    await open('/admin/announcements/an_D', [draft({ kind: 'urgent' })])
    await opened()
    await openSend()
    expect(submit().disabled).toBe(true)
    await type(count()!, '1')
    expect(submit().disabled).toBe(true)
    await type(count()!, '2')
    await click(submit())
    await settle(() => the().state === 'live', 'sent')
  })

  it('asks for a fresh sign-in first, and then goes on with the same confirmation', async () => {
    await open('/admin/announcements/an_D', [draft()], (d) => void (d.auth.reverify = reverifyData()))
    await opened()
    await openSend()
    await click(submit())
    const proof = () => $('[data-testid="reverify-dialog"]')
    await settle(() => proof() !== null, 'the proof')
    expect(the().state).toBe('draft')
    await type(proof()!.querySelector<HTMLInputElement>('input[type="password"]')!, 'right')
    await click([...proof()!.querySelectorAll('button')].find((b) => b.type === 'submit'))
    await settle(() => the().state === 'live', 'sent')
    expect(calls('POST', '/api/admin/confirm')).toHaveLength(1)
    expect(calls('POST', '/send')).toHaveLength(2)
  })

  it('shows the numbers again when the confirmation has expired, before anything is sent', async () => {
    await open('/admin/announcements/an_D', [draft({ kind: 'urgent' })])
    await opened()
    await openSend()
    await type(count()!, '2')
    m!.fx.fail('POST', '/api/admin/announcements/an_D/send', 404, { code: 'not_found' }, { times: 1 })
    await click(submit())
    await settle(() => dialogOf()!.textContent!.includes(tan.send.again), 'the message')
    await settle(() => calls('POST', '/api/admin/confirm').length === 2 && count()?.value === '', 'new numbers')
    expect(the().state).toBe('draft')
    expect(submit().disabled).toBe(true)
    await type(count()!, '2')
    await click(submit())
    await settle(() => the().state === 'live', 'sent')
  })

  it('shows the version of someone else in place of sending it, and confirms nothing by itself', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    Object.assign(the(), { rev: 2 }).texts['zh-CN']!.title = '别人改过的标题'
    await click($('[data-slot="announcement-send-open"]'))
    await settle(() => title().value === '别人改过的标题', 'their version')
    expect($('[data-slot="announcement-conflict"]')!.textContent).toContain(tan.editor.changedElsewhere)
    await settle(() => sendDialog() === null, 'no confirmation')
    expect(calls('POST', '/api/admin/confirm')).toHaveLength(1)
    expect(calls('POST', '/send')).toHaveLength(0)
  })

  it('does not send a template with a blank left in it', async () => {
    const blank = tan.templates.blanks[0]!
    await open('/admin/announcements/an_D', [
      draft({ texts: { 'zh-CN': { title: '维护', body: `于${blank}开始。` } } }),
    ])
    await opened()
    await click($('[data-slot="announcement-send-open"]'))
    await settle(() => $('[data-slot="announcement-problems"]') !== null, 'what is missing')
    expect($('[data-slot="announcement-problems"]')!.textContent).toContain(blank)
    expect(submit().disabled).toBe(true)
    expect(calls('POST', '/api/admin/confirm')).toHaveLength(0)
  })
})

describe('a sent announcement', () => {
  const ask = async (item: string, confirm: string) => {
    await click($(`[aria-label="${tan.editor.more}"]`))
    await settle(() => $('[role="menu"]') !== null, 'the menu')
    await click([...document.querySelectorAll('[role="menuitem"]')].find((x) => x.textContent === item))
    await settle(() => $('[role="alertdialog"]') !== null, 'the question')
    await click(button(confirm, $('[role="alertdialog"]')!))
  }

  it('is read only; its bar can be ended and it can be withdrawn', async () => {
    await open('/admin/announcements/an_S', [
      sentAnnouncement('an_S', 'warning', ['维护', '正文'], ['Maintenance', 'Body'], Date.now() - 1000),
    ])
    await settle(() => $('[data-fact="reads"]') !== null, 'the page')
    expect($('[data-slot="announcement-send-open"]')).toBeNull()
    expect($('[data-slot="announcement-body"]')).toBeNull()
    await ask(tan.sent.endBar, tan.sent.endBarConfirm)
    await settle(() => (the().barUntil ?? Infinity) <= Date.now(), 'ended')
    await settle(() => $('[role="alertdialog"]') === null, 'closed')
    await ask(tan.sent.withdraw, tan.sent.withdrawConfirm)
    await settle(() => the().state === 'withdrawn', 'withdrawn')
  })

  it('a deleted draft goes to the list and is not asked for again', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    const asked = calls('GET', '/api/admin/announcements/an_D').length
    await ask(tan.editor.remove, tan.editor.removeConfirm)
    await settle(() => $('[data-slot="announcements-panel"]') !== null, 'the list')
    expect(calls('GET', '/api/admin/announcements/an_D')).toHaveLength(asked)
  })

  it('names a sender whose account was deleted as the app does, not by the placeholder', async () => {
    const sent = sentAnnouncement('an_S', 'general', ['标题', '正文'], ['Title', 'Body'])
    await open('/admin/announcements/an_S', [{ ...sent, sentBy: { id: '01FXGONE', name: 'deleted-01FXGONE' } }])
    await settle(() => $('[data-fact="reads"]') !== null, 'the page')
    const page = $('[data-slot="admin-page-header"]')!.textContent
    expect(page).toContain(tan.sent.deletedAccount)
    expect(page).not.toContain('deleted-01FXGONE')
  })
})
