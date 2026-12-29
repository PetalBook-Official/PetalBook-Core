// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://book.example/"}
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { sharedSpace } from '@/api/fixtures/data/model'
import { useSpaces } from '@/api/hooks'
import { PageShareDialog } from './PageShareDialog'
import { closeEditorPage, installPageShims, mountedPage, openEditorPage } from '@/components/editor/editorPageKit'
import { t } from '@/i18n'
import { tps } from '@/i18n/pageSharing'
import { tso } from '@/i18n/sendOut'
import { tsh } from '@/i18n/sharing'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { byLabel, click, mount, settle, type FxMounted } from '@/testing/harness'
import { ours } from '@/testing/ours'

// The Share dialog of a page from its menu: "Share a link" and "Send a copy" (docs/design/apps.md §7.11).

beforeAll(installPageShims)
beforeEach(() => localStorage.clear())

let fake: FakeShell | null = null
const share = vi.fn<(data: ShareData) => Promise<void>>(async () => {})
const browser = () => Object.defineProperty(navigator, 'share', { configurable: true, value: share })
let alone: FxMounted | undefined
afterEach(async () => {
  await alone?.unmount()
  alone = undefined
  await closeEditorPage()
  fake?.remove()
  fake = null
  share.mockClear()
  Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
})

const PAGE = '01FPLAN001'
function Alone() {
  const s = useSpaces().data?.spaces[0]
  return s ? (
    <PageShareDialog
      open
      onOpenChange={() => {}}
      space={s}
      page={PAGE}
      title="Plan"
      copy={() => ({
        space: s.id,
        page: PAGE,
        title: 'Plan',
        readMarkdown: () => '',
        unsaved: false,
        files: [],
        sheetPdf: false,
        onPrint: () => {},
      })}
    />
  ) : null
}

const q = (sel: string) => document.querySelector<HTMLElement>(sel)
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)]
const options = () => all('[data-slot="action-menu"] [role="option"]')
const dialogEl = () => q('[data-slot="dialog-content"]')
// What is in the part that is shown, or in the step for files.
const shown = (sel: string) => all(sel).filter((e) => !e.closest('[inert]'))
const choice = (label: string) => shown(`[data-choice="${label}"]`)[0] ?? null
const rowsShown = () => shown('[data-part="copy"] [data-choice]').map((e) => e.dataset.choice)
const buttons = () => shown('[data-slot="dialog-content"] [data-slot="share-dialog-footer"] [data-slot="button"]')
// What a button says: of the two the link's button keeps the room of, the one that is seen.
const said = (b: Element) =>
  (b.querySelector('.invisible') ? b.querySelector('span > span:not(.invisible)')! : b).textContent
const foot = () => buttons().map(said)
const button = (label: string) => buttons().find((b) => said(b) === label)
const download = () => shown('a[data-export-download]')[0] as HTMLAnchorElement | undefined
const part = (label: string) => all('[role="radio"]').find((r) => r.textContent === label)!
const menu = () => click(byLabel(t.editor.more)!)
async function openShare() {
  await menu()
  await settle(() => options().length > 0, 'the menu')
  await click(options().find((o) => o.textContent?.trim() === tsh.share)!)
  await settle(() => dialogEl() !== null, 'the dialog')
}
async function dialog() {
  await openShare()
  await click(part(tso.copyPart))
}
const noExport = (space: ReturnType<typeof sharedSpace>) => void (space.info.canExport = false)
const boxes = () => shown('[data-slot="copy-files"] li input') as HTMLInputElement[]
const rows = boxes
const sent = () => fake!.calls.filter((c) => c.name === 'share.open').map((c) => c.payload)
const writes = () => mountedPage().requests.filter((r) => r.method !== 'GET' && r.url.includes('/sharing'))
const page = (body: string, prepare?: Parameters<typeof openEditorPage>[4]) =>
  openEditorPage(body, 'editor', {}, undefined, prepare)
const shell = (calls: string[] = ['share.open'], options: Parameters<typeof installFakeShell>[0] = {}) =>
  (fake = installFakeShell({ calls, platform: 'android', ...options }))
// The plan of an export answered by `answer`, everything else by the fixture server.
function planned(answer: () => Promise<Response>) {
  const real = globalThis.fetch
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
    String(input instanceof Request ? input.url : input).includes('/export/plan')
      ? answer()
      : real(input, init)) as typeof fetch
}
const press = async (label: string) => click(shown('button').find((b) => b.textContent === label))
const attachments = async () => {
  await click(choice(tso.attachments))
  await settle(() => q('[data-slot="copy-files"]') !== null, 'the step')
}
const alert = () =>
  shown('[data-slot="dialog-content"] [role="alert"]')
    .map((e) => e.textContent)
    .join('')

describe('the two parts', () => {
  it('open on the link, and are not remembered', async () => {
    await page('正文')
    await openShare()
    expect(part(tso.linkPart).getAttribute('aria-checked')).toBe('true')
    expect(q('[data-part="copy"]')!.hasAttribute('inert')).toBe(true)
    expect(q('[data-part="link"]')!.hasAttribute('inert')).toBe(false)
    await click(part(tso.copyPart))
    expect(q('[data-part="link"]')!.hasAttribute('inert')).toBe(true)
    expect(q('[data-part="copy"]')!.hasAttribute('inert')).toBe(false)
    await click(q('[data-slot="dialog-close"]'))
    await settle(() => dialogEl() === null, 'closed')
    await openShare()
    expect(part(tso.linkPart).getAttribute('aria-checked')).toBe('true')
  })

  it('sends the link as the foot says, and changes no access', async () => {
    browser()
    await page('正文')
    await openShare()
    await settle(() => !!button(tso.sendLink), 'the link')
    expect(foot()).toEqual([tsh.copyLink, tso.sendLink])
    await click(button(tso.sendLink))
    expect(share).toHaveBeenCalledTimes(1)
    const data = share.mock.calls[0]![0]
    expect(data.title).toBe('当前页')
    expect(data.url).toMatch(/^https:\/\/book\.example\/s\/[^/]+\/p\/[^/]+$/)
    expect(writes()).toEqual([])
  })

  it('has Done where nothing can send', async () => {
    await page('正文')
    await openShare()
    await settle(() => !!button(tsh.copyLink), 'the link')
    expect(foot()).toEqual([tsh.copyLink, tsh.done])
  })

  it('neither copies nor sends a link that has ended', async () => {
    browser()
    await openEditorPage('正文', 'owner')
    const fx = mountedPage().fx
    const s = fx.data.spaces.find((x) => x.pages.some((p) => p.meta.title === '当前页'))!
    const p = s.pages.find((x) => x.meta.title === '当前页')!
    ;(s.pageSharing ??= {})[p.id] = {
      who: 'anyone',
      link: { id: '01FLINK001', key: 'k3y', ends: Date.parse('2026-01-02T12:00:00Z') },
      openers: [],
    }
    await openShare()
    await settle(() => !!button(tso.sendLink), 'the link')
    expect(q('[data-part="link"]')!.textContent).toContain(tps.endedOn('|').split('|')[0]!)
    expect(buttons().map((b) => (b as HTMLButtonElement).disabled)).toEqual([true, true])
  })
})

describe('what a copy can be, by what the window can do', () => {
  const PDF = 'PDF'
  const print = t.exporting.print
  const md = t.exporting.markdown
  const html = t.exporting.html
  const table: [string, () => void, string[], string[]][] = [
    ['a computer', () => {}, [print, md, html], [tso.printView]],
    ['a browser with a sheet', browser, [print, md, html, tso.text], [tso.printView]],
    ['a phone that sends files', () => void shell(), [md, html, tso.text], [t.exporting.download, tso.send]],
    [
      'a phone that makes a PDF',
      () => void shell(['share.open', 'share.open.pdf']),
      [PDF, md, html, tso.text],
      [tso.send],
    ],
    [
      'a phone that prints',
      () => void shell(['share.open', 'page.print']),
      [print, md, html, tso.text],
      [tso.printView],
    ],
  ]
  for (const [name, able, expected, first] of table) {
    it(name, async () => {
      able()
      await page('正文')
      await dialog()
      expect(rowsShown()).toEqual(expected)
      expect(shown(`[data-choice="${expected[0]}"]`)[0]!.getAttribute('aria-pressed')).toBe('true')
      await settle(() => foot().join() === first.join(), `the foot ${first.join()} (${foot().join()})`)
    })
    it(`${name}, where nothing may be exported: only the sentence`, async () => {
      able()
      await page('![a](/assets/01A/p.jpg)', noExport)
      await dialog()
      expect(rowsShown()).toEqual([])
      expect(shown('[data-slot="no-copies"]')[0]!.textContent).toBe(tso.noExport)
      expect(foot()).toEqual([])
    })
  }
})

describe('a file of the server', () => {
  it('is a plain link, off until the plan is there, and of the format chosen', async () => {
    await page('正文')
    await dialog()
    await click(choice(t.exporting.markdown))
    await settle(() => !!download(), 'the link')
    expect(download()!.getAttribute('href')).toMatch(/\/export\?page=[^&]+&format=md$/)
    expect(download()!.hasAttribute('download')).toBe(true)
    await click(choice(t.exporting.html))
    await settle(() => !!download()?.getAttribute('href')?.endsWith('format=html'), 'the other link')
  })

  it('says there is no connection, in place', async () => {
    await page('正文')
    await dialog()
    planned(() => Promise.reject(new TypeError('Failed to fetch')))
    await click(choice(t.exporting.markdown))
    await settle(() => alert() === tso.why.offline, `said: ${alert()}`)
    expect(download()).toBeUndefined()
  })

  it('says where it is too large, with the button off', async () => {
    await page('正文')
    await dialog()
    planned(async () =>
      ours(JSON.stringify({ mode: 'job', files: 3000, bytes: 1, type: 'application/zip', days: 7 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    await click(choice(t.exporting.markdown))
    await settle(() => alert() === t.exporting.tooLarge(3000), `said: ${alert()}`)
    expect((button(t.exporting.download) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('the print view as a way to a PDF', () => {
  it('is opened from the foot, in the same tab', async () => {
    await page('正文')
    await dialog()
    await press(tso.printView)
    await settle(() => q('[data-slot="print-route"]') !== null, 'the print view')
  })

  it('is not offered in a phone app that does not print: Markdown is chosen', async () => {
    shell([])
    await page('正文')
    await dialog()
    expect(rowsShown()).toEqual([t.exporting.markdown, t.exporting.html])
    expect(choice(t.exporting.markdown)!.getAttribute('aria-pressed')).toBe('true')
  })
})

describe('without an account, or as another person', () => {
  async function single(local: boolean, published = false) {
    let space = ''
    if (local) fake = installFakeShell({ platform: 'desktop', calls: [], place: 'local' })
    alone = await mount(<Alone />, {
      fixtures: true,
      entries: (fx) => {
        const s = fx.data.spaces[0]
        space = s.info.id
        s.pages.push({ id: PAGE, folder: '', file: 'Plan.md', meta: { title: 'Plan' }, body: '', updated: 0 })
        if (published) s.pages.at(-1)!.meta.publish = true
        return [`/s/${space}`]
      },
    })
    await settle(() => dialogEl() !== null, 'the dialog')
  }

  it('has the link of the server, with who can open it', async () => {
    await single(false)
    await settle(() => !!button(tsh.copyLink), 'the link')
    expect(part(tso.linkPart).getAttribute('aria-checked')).toBe('true')
    expect(q('[data-part="link"]')!.textContent).toContain(tso.reach.members)
  })

  it('has the copy alone, and no capsule, where there is no address for others', async () => {
    await single(true)
    await settle(() => rowsShown().includes(t.exporting.markdown), 'the rows')
    expect(all('[role="radio"]')).toEqual([])
  })
})

describe('text and files', () => {
  it('sends the text as it is on screen', async () => {
    browser()
    await page('**粗体**的正文')
    await dialog()
    await click(choice(tso.text))
    await press(tso.send)
    expect(share.mock.calls[0]![0].text).toBe('当前页\n\n粗体的正文')
  })

  it('says so where the text is too long, and sends nothing', async () => {
    browser()
    await page('长'.repeat(50_001))
    await dialog()
    await click(choice(tso.text))
    await press(tso.send)
    await settle(() => alert() === tso.tooLong, 'said')
    expect(share).not.toHaveBeenCalled()
  })

  it('sends the attachments chosen, at most 20 of many', async () => {
    shell()
    await page(Array.from({ length: 100 }, (_, i) => `[文件 ${i}](/assets/01A/${i}.pdf)`).join(' '))
    await dialog()
    await attachments()
    await settle(() => boxes().length === 10, 'the first ten')
    for (let i = 0; i < 2; i++) await press(t.longList.showMore(i === 0 ? 50 : 40))
    expect(boxes()).toHaveLength(100)
    for (const box of boxes().slice(0, 20)) await click(box)
    expect(boxes()[20]!.disabled).toBe(true)
    expect(document.body.textContent).toContain(tso.tooMany(20))
    await press(tso.send)
    await settle(() => fake!.calls.some((c) => c.name === 'share.open'), 'the sheet')
    const { payload } = fake!.calls.find((c) => c.name === 'share.open')!
    const files = (payload as { files: { name: string }[] }).files
    expect([files.length, files[0]!.name]).toEqual([20, '文件 0.pdf'])
  })

  it('selects all that is listed, as many as can be sent, and clears them again', async () => {
    shell()
    await page(
      `${Array.from({ length: 30 }, (_, i) => `[文件 ${i}](/assets/01A/${i}.pdf)`).join(' ')} [表](/assets/01A/t.xlsx)`,
    )
    await dialog()
    await attachments()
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
    shell()
    await page('![照片](/assets/01A/p.jpg) [表](/assets/01A/t.xlsx) [包](/assets/01A/z.zip)')
    await dialog()
    expect(choice(tso.attachments)!.textContent).toContain(tso.attachmentsHint(3))
    await click(choice(tso.attachments))
    await settle(() => rows().length === 1, 'the picture')
    await press(tso.otherFiles(2))
    await settle(() => rows().length === 3, 'all of them')
  })

  it('lists other files at once where there is no picture', async () => {
    shell()
    await page('[表](/assets/01A/t.xlsx)')
    await dialog()
    await attachments()
    await settle(() => rows().length === 1, 'the file')
    expect(document.body.textContent).not.toContain(tso.otherFiles(1))
  })

  it('keeps the files ticked over going back', async () => {
    shell()
    await page('[a](/assets/01A/a.pdf) [b](/assets/01A/b.pdf)')
    await dialog()
    await attachments()
    await click(boxes()[1])
    await press(tso.back)
    await settle(() => !!choice(tso.attachments), 'the rows')
    expect(choice(tso.attachments)!.textContent).toContain(tso.picked(1))
    await attachments()
    expect(boxes().map((b) => b.checked)).toEqual([false, true])
  })

  it('has no attachments on a computer: they come with the Markdown', async () => {
    browser()
    await page('[a](/assets/01A/a.pdf)')
    await dialog()
    expect(choice(tso.attachments)).toBeNull()
  })

  it('cuts a long name and keeps its extension', async () => {
    shell()
    await page(`[${'很长的文件名'.repeat(20)}.pdf](/assets/01A/a.pdf)`)
    await dialog()
    await attachments()
    const name = shown('[data-slot="copy-files"] li span[title]')[0]!
    expect(name.textContent!.endsWith('.pdf')).toBe(true)
    expect(name.textContent).toContain('…')
    expect(name.getAttribute('title')).toContain('很长的文件名'.repeat(20))
  })

  it("sends the page as the export's own file", async () => {
    shell()
    await page('正文')
    await dialog()
    await click(choice(t.exporting.markdown))
    await settle(() => !(button(tso.send) as HTMLButtonElement).disabled, 'the plan')
    await press(tso.send)
    await settle(() => sent().length === 1, 'the sheet')
    const [{ files }] = sent() as [{ files: { path: string; name: string }[] }]
    expect(files[0]!.path).toMatch(/^\/api\/spaces\/[^/]+\/export\?page=[^&]+&format=md$/)
    expect(files[0]!.name).toBe('当前页.md')
  })

  it('has a PDF made by the shell, light until it answers', async () => {
    let done = () => {}
    shell(['share.open', 'share.open.pdf'], {
      answers: { 'share.open': () => new Promise<void>((r) => (done = r)) },
    })
    await page('正文')
    document.documentElement.classList.add('dark')
    await dialog()
    await press(tso.send)
    await settle(() => sent().length === 1, 'asked')
    expect(sent()[0]).toMatchObject({ pdf: { name: '当前页.pdf' } })
    expect(document.documentElement.classList.contains('dark')).toBe(false)
    await act(async () => done())
    await settle(() => dialogEl() === null, 'closed')
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    document.documentElement.classList.remove('dark')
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
    await attachments()
    await settle(() => boxes().length > 0, 'the list')
    // No other files: no button that offers none.
    expect(document.body.textContent).not.toContain(tso.otherFiles(0))
    await press(tso.send)
    await settle(() => alert().includes(tso.why.offline), 'why')
    expect(q('[data-slot="copy-files"]')).not.toBeNull()
  })
})
