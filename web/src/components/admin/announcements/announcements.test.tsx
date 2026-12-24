// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { announcement, sentAnnouncement, type AnnouncementRec } from '@/api/fixtures/data/announcements'
import { reverifyData } from '@/api/fixtures/routes/reverify'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tan } from '@/i18n/announcements'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { AdminGate } from '../AdminGate'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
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
const count = () => dialogOf()!.querySelector<HTMLInputElement>('input')!
const opened = () => settle(() => $('[data-slot="announcement-send-open"]') !== null, 'the editor')
async function openSend() {
  await click($('[data-slot="announcement-send-open"]'))
  await settle(() => dialogOf()?.querySelector('input') != null, 'the confirmation')
}

describe('the administration of announcements', () => {
  it('lists a page of 50 of them and goes on to the next', async () => {
    const many = Array.from({ length: 100 }, (_, i) =>
      sentAnnouncement(
        `an_${String(i).padStart(3, '0')}`,
        'general',
        [`公告 ${i} ${'很长的标题'.repeat(12)}`, '正文'],
        ['x', 'y'],
        Date.parse('2026-11-01T00:00:00Z') + i * 60_000,
      ),
    )
    await open('/admin/announcements', many)
    await settle(() => rows().length > 0, 'the list')
    expect(rows()).toHaveLength(50)
    const next = document.querySelector<HTMLElement>(`[aria-label="${tan.list.next}"]`) ?? null
    const button =
      next ??
      [...document.querySelectorAll('button')].find((b) =>
        /下一页|Next/.test(b.textContent + (b.getAttribute('aria-label') ?? '')),
      )
    await click(button)
    await settle(() => calls('GET', 'cursor=50').length > 0 && rows()[0]?.dataset.announcement === 'an_049', 'page two')
  })

  it('makes a draft of the chosen kind and opens its editor', async () => {
    await open('/admin/announcements', [])
    await settle(() => $('[data-slot="announcement-new"]') !== null, 'the button')
    await click($('[data-slot="announcement-new"]'))
    await settle(() => $('[data-slot="announcement-create"]') !== null, 'the dialog')
    await click($('input[value="urgent"]'))
    await click(
      $('[data-slot="announcement-create"]')!.closest('[role="dialog"]')!.querySelector('button[type="submit"]'),
    )
    await opened()
    expect(m!.fx.data.announcements[0]!.kind).toBe('urgent')
    expect($('[data-slot="announcement-channels"]')!.textContent).toContain(tan.editor.barUrgent)
    // What is not built yet is not there at all.
    expect(document.body.textContent).not.toMatch(/邮件|模板|E-mail/)
  })

  it('asks for the number of people, confirms the revision shown, and sends', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    await openSend()
    expect(JSON.parse(calls('POST', '/api/admin/confirm')[0]!.body!)).toEqual({
      action: 'send_announcement',
      announcement: 'an_D',
      rev: 1,
    })
    expect(dialogOf()!.textContent).toContain(tan.send.title(2))
    // An address is words, not a box: only the number of people is a field.
    const hosts = dialogOf()!.querySelector('[data-slot="announcement-hosts"]')!
    expect(hosts.textContent).toContain('status.example.com')
    expect([hosts, ...hosts.querySelectorAll('*')].some((el) => /(^|\s)border(\s|$)/.test(el.className))).toBe(false)
    expect(submit().disabled).toBe(true)
    await type(count(), '1')
    expect(submit().disabled).toBe(true)
    await type(count(), '2')
    await click(submit())
    await settle(() => m!.fx.data.announcements[0]!.state === 'live', 'sent')
    await settle(() => $('[data-fact="reads"]') !== null, 'the sent page')
  })

  it('asks for a fresh sign-in first, and then goes on with the same confirmation', async () => {
    await open('/admin/announcements/an_D', [draft()], (d) => void (d.auth.reverify = reverifyData()))
    await opened()
    await openSend()
    await type(count(), '2')
    await click(submit())
    const proof = () => $('[data-testid="reverify-dialog"]')
    await settle(() => proof() !== null, 'the proof')
    expect(m!.fx.data.announcements[0]!.state).toBe('draft')
    await type(proof()!.querySelector<HTMLInputElement>('input[type="password"]')!, 'right')
    await click([...proof()!.querySelectorAll('button')].find((b) => b.type === 'submit'))
    await settle(() => m!.fx.data.announcements[0]!.state === 'live', 'sent')
    expect(calls('POST', '/api/admin/confirm')).toHaveLength(1)
    expect(calls('POST', '/send')).toHaveLength(2)
  })

  it('saves what was changed before confirming, and confirms again only after a further press', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    await type($<HTMLInputElement>('input[lang="zh-CN"]')!, '周日维护')
    await openSend()
    expect(calls('PUT', '/api/admin/announcements/an_D')).toHaveLength(1)
    expect(JSON.parse(calls('POST', '/api/admin/confirm')[0]!.body!).rev).toBe(2)
    await click([...dialogOf()!.querySelectorAll('button')].find((b) => b.textContent === tan.send.cancel))
    await settle(() => sendDialog() === null, 'closed')
    await type($<HTMLInputElement>('input[lang="zh-CN"]')!, '周一维护')
    await openSend()
    expect(calls('POST', '/api/admin/confirm')).toHaveLength(2)
    expect(JSON.parse(calls('POST', '/api/admin/confirm')[1]!.body!).rev).toBe(3)
  })

  it('says that someone else changed it, shows their version, and confirms nothing by itself', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    const theirs = m!.fx.data.announcements[0]!
    theirs.rev = 2
    theirs.texts['zh-CN']!.title = '别人改过的标题'
    await click($('[data-slot="announcement-send-open"]'))
    await settle(() => $('[data-slot="announcement-conflict"]') !== null, 'the message')
    await settle(() => $<HTMLInputElement>('input[lang="zh-CN"]')!.value === '别人改过的标题', 'their version')
    expect($('[data-slot="announcement-conflict"]')!.textContent).toContain(tan.editor.changedElsewhere)
    await settle(() => sendDialog() === null, 'no confirmation')
    expect(calls('POST', '/api/admin/confirm')).toHaveLength(1)
    expect(calls('POST', '/send')).toHaveLength(0)
  })

  it('keeps what was typed when a save finds it changed, until the person loads the new one', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    await type($<HTMLInputElement>('input[lang="zh-CN"]')!, '我的标题')
    m!.fx.data.announcements[0]!.rev = 2
    await click($('[data-slot="save-bar-save"]'))
    await settle(() => $('[data-slot="announcement-conflict"]') !== null, 'the message')
    expect($<HTMLInputElement>('input[lang="zh-CN"]')!.value).toBe('我的标题')
    await click($('[data-slot="announcement-conflict"] button'))
    await settle(() => $<HTMLInputElement>('input[lang="zh-CN"]')!.value === '周六维护', 'theirs')
  })

  it('a sent one is read only; its bar can be ended and it can be withdrawn', async () => {
    await open('/admin/announcements/an_S', [
      sentAnnouncement('an_S', 'warning', ['维护', '正文'], ['Maintenance', 'Body'], Date.now() - 1000),
    ])
    await settle(() => $('[data-fact="reads"]') !== null, 'the page')
    expect($('[data-slot="announcement-send-open"]')).toBeNull()
    expect($('textarea')).toBeNull()
    const menu = async (item: string) => {
      await click($(`[aria-label="${tan.editor.more}"]`))
      await settle(() => $('[role="menu"]') !== null, 'the menu')
      await click([...document.querySelectorAll('[role="menuitem"]')].find((x) => x.textContent === item))
      await settle(() => $('[role="alertdialog"]') !== null, 'the question')
    }
    await menu(tan.sent.endBar)
    await click(
      [...document.querySelectorAll('[role="alertdialog"] button')].find(
        (b) => b.textContent === tan.sent.endBarConfirm,
      ),
    )
    await settle(() => (m!.fx.data.announcements[0]!.barUntil ?? Infinity) <= Date.now(), 'ended')
    await settle(() => $('[role="alertdialog"]') === null, 'closed')
    await menu(tan.sent.withdraw)
    await click(
      [...document.querySelectorAll('[role="alertdialog"] button')].find(
        (b) => b.textContent === tan.sent.withdrawConfirm,
      ),
    )
    await settle(() => m!.fx.data.announcements[0]!.state === 'withdrawn', 'withdrawn')
  })

  it('a deleted draft goes to the list and is not asked for again', async () => {
    await open('/admin/announcements/an_D', [draft()])
    await opened()
    await click($(`[aria-label="${tan.editor.more}"]`))
    await settle(() => $('[role="menuitem"]') !== null, 'the menu')
    await click($('[role="menuitem"]'))
    await settle(() => $('[role="alertdialog"]') !== null, 'the question')
    const asked = calls('GET', '/api/admin/announcements/an_D').length
    await click(
      [...document.querySelectorAll('[role="alertdialog"] button')].find(
        (b) => b.textContent === tan.editor.removeConfirm,
      ),
    )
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

  const segment = (value: string) => $<HTMLButtonElement>(`[data-slot="segmented"] [data-value="${value}"]`)!
  const barPreview = () => $('[data-slot="announcement-preview-bar"]')
  const days = () => $<HTMLInputElement>('[data-slot="announcement-days"]')
  const barSwitch = () => $<HTMLElement>('[data-slot="announcement-channels"] [role="switch"]')
  const save = async () => {
    const rev = m!.fx.data.announcements[0]!.rev
    await click($('[data-slot="save-bar-save"]'))
    await settle(() => m!.fx.data.announcements[0]!.rev > rev, 'saved')
  }

  it('changes the level of a draft, with the bar and the days of the new level, and the preview at once', async () => {
    await open('/admin/announcements/an_D', [draft({ kind: 'general', bar: false })])
    await opened()
    expect(segment('general').getAttribute('aria-checked')).toBe('true')
    expect(days()).toBeNull()
    await click(segment('urgent'))
    expect(segment('urgent').getAttribute('aria-checked')).toBe('true')
    expect(days()!.value).toBe('30')
    expect(barSwitch()).toBeNull()
    expect(segment('blue')).toBeNull()
    await click(segment('warning'))
    expect(days()!.value).toBe('7')
    expect(barSwitch()!.getAttribute('aria-checked')).toBe('true')
    await save()
    expect(m!.fx.data.announcements[0]).toMatchObject({ kind: 'warning', color: 'amber', bar: true, barDays: 7 })
  })

  it('keeps the bar and the days the person set when the level changes', async () => {
    await open('/admin/announcements/an_D', [draft({ kind: 'general', bar: false })])
    await opened()
    await click(barSwitch())
    await type(days()!, '12')
    await click(segment('warning'))
    expect(days()!.value).toBe('12')
    await click(barSwitch())
    await click(segment('general'))
    await click(segment('warning'))
    expect(barSwitch()!.getAttribute('aria-checked')).toBe('false')
    await click(segment('urgent'))
    expect(days()!.value).toBe('12')
    await save()
    expect(m!.fx.data.announcements[0]).toMatchObject({ kind: 'urgent', bar: true, barDays: 12 })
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

  it('offers blue or white for a general one alone, and goes back to the level color', async () => {
    await open('/admin/announcements/an_D', [draft({ kind: 'general', bar: true })])
    await opened()
    expect(segment('blue').textContent).toBe(tan.editor.colors.blue)
    await click(segment('white'))
    await click($('[data-slot="announcement-preview-open"]'))
    await settle(() => barPreview() !== null, 'the preview')
    expect(barPreview()!.dataset.color).toBe('white')
    await save()
    expect(m!.fx.data.announcements[0]!.color).toBe('white')
    await click(segment('warning'))
    expect(segment('white')).toBeNull()
    expect(barPreview()!.dataset.color).toBe('amber')
    await click(segment('general'))
    expect(segment('blue').getAttribute('aria-checked')).toBe('true')
  })
})
