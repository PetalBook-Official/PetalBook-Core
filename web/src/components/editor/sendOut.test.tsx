// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://book.example/"}
import { act } from 'react'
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
const press = async (label: string) =>
  click([...document.querySelectorAll('button')].find((b) => b.textContent === label))
const rows = () => [...document.querySelectorAll<HTMLInputElement>('[data-slot="send-dialog"] li input')]
const sent = () => fake!.calls.filter((c) => c.name === 'share.open').map((c) => c.payload)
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

  it('selects all that is listed, as many as can be sent, and clears them again', async () => {
    fake = installFakeShell({ calls: ['share.open'], platform: 'android' })
    await page(
      `${Array.from({ length: 30 }, (_, i) => `[文件 ${i}](/assets/01A/${i}.pdf)`).join(' ')} [表](/assets/01A/t.xlsx)`,
    )
    await dialog()
    await click(choice(tso.attachments))
    const all = () => document.querySelector<HTMLInputElement>('[data-slot="send-all"]')!
    await settle(() => !!all(), 'the box for all')
    await click(all())
    await settle(() => document.body.textContent!.includes(tso.picked(20)), 'twenty of them')
    expect([all().checked, document.body.textContent!.includes(tso.tooMany(20))]).toEqual([true, true])
    // The file that is not listed yet is not among them.
    expect(document.body.textContent).toContain(tso.otherFiles(1))
    await click(all())
    await settle(() => document.body.textContent!.includes(tso.picked(0)), 'none')
  })

  it('lists pictures first, and the other files behind a button, which a search also covers', async () => {
    fake = installFakeShell({ calls: ['share.open'], platform: 'android' })
    await page('![照片](/assets/01A/p.jpg) [表](/assets/01A/t.xlsx) [包](/assets/01A/z.zip)')
    await dialog()
    expect(choice(tso.attachments)!.textContent).toContain(tso.attachmentsHint(3))
    await click(choice(tso.attachments))
    await settle(() => rows().length === 1, 'the picture')
    await press(tso.otherFiles(2))
    await settle(() => rows().length === 3, 'all of them')
  })

  it('lists other files at once where there is no picture', async () => {
    fake = installFakeShell({ calls: ['share.open'], platform: 'android' })
    await page('[表](/assets/01A/t.xlsx)')
    await dialog()
    await click(choice(tso.attachments))
    await settle(() => rows().length === 1, 'the file')
    expect(document.body.textContent).not.toContain(tso.otherFiles(1))
  })

  it("sends the page as the export's own file", async () => {
    fake = installFakeShell({ calls: ['share.open'], platform: 'android' })
    await page('正文')
    await dialog()
    await click(choice(tso.file))
    await settle(() => !!choice('Markdown'), 'the formats')
    expect(choice('PDF')).toBeNull()
    await click(choice('Markdown'))
    await settle(() => sent().length === 1, 'the sheet')
    const [{ files }] = sent() as [{ files: { path: string; name: string }[] }]
    expect(files[0]!.path).toMatch(/^\/api\/spaces\/[^/]+\/export\?page=[^&]+&format=md$/)
    expect(files[0]!.name).toBe('当前页.md')
  })

  it('has a PDF made by the shell, light until it answers', async () => {
    let done = () => {}
    fake = installFakeShell({
      calls: ['share.open', 'share.open.pdf'],
      platform: 'android',
      answers: { 'share.open': () => new Promise<void>((r) => (done = r)) },
    })
    await page('正文')
    document.documentElement.classList.add('dark')
    await dialog()
    await click(choice(tso.file))
    await settle(() => !!choice('PDF'), 'the formats')
    await click(choice('PDF'))
    await settle(() => sent().length === 1, 'asked')
    expect(sent()[0]).toMatchObject({ pdf: { name: '当前页.pdf' } })
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    await act(async () => done())
    await settle(() => q('[data-slot="send-dialog"]') === null, 'closed')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    document.documentElement.classList.remove('dark')
  })

  it('has no file where the organization does not let the page out', async () => {
    fake = installFakeShell({ calls: ['share.open', 'share.open.pdf'], platform: 'android' })
    await page('正文', noExport)
    await dialog()
    expect(choice(tso.file)).toBeNull()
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
