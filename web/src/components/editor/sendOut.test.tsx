// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://book.example/"}
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { sharedSpace } from '@/api/fixtures/data/model'
import { t } from '@/i18n'
import { tso } from '@/i18n/sendOut'
import { tsh } from '@/i18n/sharing'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { byLabel, click, settle } from '@/testing/harness'
import { closeEditorPage, installPageShims, mountedPage, openEditorPage } from './editorPageKit'

// "Send to another app…" in the page's menu (docs/design/apps.md §7.11).

beforeAll(installPageShims)
beforeEach(() => localStorage.clear())

let fake: FakeShell | null = null
const share = vi.fn<(data: ShareData) => Promise<void>>(async () => {})
const browser = () => Object.defineProperty(navigator, 'share', { configurable: true, value: share })
afterEach(async () => {
  await closeEditorPage()
  fake?.remove()
  fake = null
  share.mockClear()
  Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
})

const q = (sel: string) => document.querySelector<HTMLElement>(sel)
const options = () => [...document.querySelectorAll<HTMLElement>('[data-slot="action-menu"] [role="option"]')]
const option = (label: string) => options().find((o) => o.textContent?.trim() === label)
const menu = async () => {
  await click(byLabel(t.editor.more)!)
  await settle(() => options().length > 0, 'the menu')
}
const choice = (label: string) => q(`[data-choice="${label}"]`)
const dialog = async () => {
  await menu()
  await click(option(tso.menu))
  await settle(() => q('[data-slot="send-dialog"]') !== null, 'the dialog')
}
const noExport = (space: ReturnType<typeof sharedSpace>) => void (space.info.canExport = false)
const writes = () => mountedPage().requests.filter((r) => r.method !== 'GET' && r.url.includes('/sharing'))
const page = (body: string, prepare?: Parameters<typeof openEditorPage>[4]) =>
  openEditorPage(body, 'editor', {}, undefined, prepare)

describe('sending a page to another app', () => {
  it('is not offered where nothing can send', async () => {
    await page('正文')
    await menu()
    expect(option(tso.menu)).toBeUndefined()
    expect(option(tso.menuNow)).toBeUndefined()
  })

  it('sends the link and says who can open it, and changes no access', async () => {
    browser()
    await page('正文')
    await dialog()
    await settle(() => !!choice(tso.link)?.textContent?.includes(tso.reach.members), 'who can open it')
    await click(choice(tso.link))
    expect(share).toHaveBeenCalledTimes(1)
    const sent = share.mock.calls[0]![0]
    expect(sent.title).toBe('当前页')
    expect(sent.url).toMatch(/^https:\/\/book\.example\/s\/[^/]+\/p\/[^/]+$/)
    await settle(() => q('[data-slot="send-dialog"]') === null, 'closed')
    expect(writes()).toEqual([])
  })

  it('leads to the Share dialog for the access', async () => {
    browser()
    await page('正文')
    await dialog()
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === tso.manage))
    await settle(() => document.body.textContent!.includes(tsh.general), 'the Share dialog')
    expect(share).not.toHaveBeenCalled()
  })

  it('sends the text as it is on screen', async () => {
    browser()
    await page('**粗体**的正文')
    await dialog()
    await click(choice(tso.text))
    expect(share.mock.calls[0]![0].text).toBe('当前页\n\n粗体的正文')
  })

  it('says so where the text is too long, and sends nothing', async () => {
    browser()
    await page('长'.repeat(50_001))
    await dialog()
    await click(choice(tso.text))
    await settle(() => q('[data-slot="send-dialog"] [role="alert"]')?.textContent === tso.tooLong, 'said')
    expect(share).not.toHaveBeenCalled()
  })

  it('has no text where the organization does not let it out', async () => {
    browser()
    await page('正文', noExport)
    await dialog()
    expect(choice(tso.link)).not.toBeNull()
    expect(choice(tso.text)).toBeNull()
  })

  it('opens the sheet at once where the text is all there is, without a "…"', async () => {
    // A computer's local place: its pages have no address for others.
    fake = installFakeShell({ calls: ['share.open'] })
    await page('只有文字')
    await menu()
    expect(option(tso.menu)).toBeUndefined()
    await click(option(tso.menuNow))
    await settle(() => fake!.calls.some((c) => c.name === 'share.open'), 'the sheet')
    const { payload } = fake.calls.find((c) => c.name === 'share.open')!
    expect(payload).toMatchObject({ title: '当前页', text: '当前页\n\n只有文字' })
    expect(q('[data-slot="send-dialog"]')).toBeNull()
  })

  it('sends the attachments chosen, at most 20 of many', async () => {
    fake = installFakeShell({ calls: ['share.open'], platform: 'android' })
    await page(Array.from({ length: 100 }, (_, i) => `[文件 ${i}](/assets/01A/${i}.pdf)`).join(' '))
    await dialog()
    await click(choice(tso.attachments))
    const boxes = () => [...document.querySelectorAll<HTMLInputElement>('[data-slot="send-dialog"] li input')]
    await settle(() => boxes().length === 10, 'the first ten')
    for (let i = 0; i < 2; i++)
      await click(
        [...document.querySelectorAll('[data-slot="send-dialog"] button')].find(
          (b) => b.textContent === t.longList.showMore(i === 0 ? 50 : 40),
        ),
      )
    expect(boxes()).toHaveLength(100)
    for (const box of boxes().slice(0, 20)) await click(box)
    expect(boxes()[20]!.disabled).toBe(true)
    expect(document.body.textContent).toContain(tso.tooMany(20))
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === tso.send))
    await settle(() => fake!.calls.some((c) => c.name === 'share.open'), 'the sheet')
    const { payload } = fake.calls.find((c) => c.name === 'share.open')!
    const files = (payload as { files: { name: string }[] }).files
    expect([files.length, files[0]!.name]).toEqual([20, '文件 0.pdf'])
  })

  it('says why the files could not be sent, and stays', async () => {
    fake = installFakeShell({
      calls: ['share.open'],
      platform: 'android',
      answers: {
        'share.open': () => {
          throw { code: 'offline' }
        },
      },
    })
    await page('[a](/assets/01A/a.pdf)')
    await dialog()
    await click(choice(tso.attachments))
    await settle(() => !!q('[data-slot="send-dialog"] li input'), 'the list')
    await click([...document.querySelectorAll('button')].find((b) => b.textContent === tso.send))
    await settle(() => !!q('[data-slot="send-dialog"] [role="alert"]')?.textContent?.includes(tso.why.offline), 'why')
    expect(q('[data-slot="send-dialog"]')).not.toBeNull()
  })
})
