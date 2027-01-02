// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { ImportReport } from '@/api/types'
import { SidebarProvider } from '@/components/ui/sidebar'
import { connectionZhCN } from '@/i18n/connection/zh-CN'
import { t } from '@/i18n'
import { badWire } from '@/testing/badWire'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import ImportPage from './ImportPage'

beforeAll(installDomShims)
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

// `report`: what the server answers, in place of the fixtures' own.
async function importWith(lost: number, report?: Partial<ImportReport>) {
  m = await mount(null, {
    routes: [
      {
        path: '/s/:space/import',
        element: (
          <SidebarProvider>
            <ImportPage />
          </SidebarProvider>
        ),
      },
    ],
    entries: ['/s/default/import'],
    fixtures: { mode: 'single' },
  })
  const picker = () => document.querySelector<HTMLInputElement>('input[type="file"]')
  await settle(() => picker() !== null, 'the page')
  if (report) m.fx.reply('POST', '/api/spaces/:space/import', { pages: 1, files: 0, skipped: [], ...report })
  const net = badWire(globalThis.fetch)
  globalThis.fetch = net.wire
  net.fault(/\/import/, { kind: 'reset', deliver: true }, { method: 'POST', times: lost })
  Object.defineProperty(picker()!, 'files', { value: [new File(['# One'], 'one.md')] })
  picker()!.dispatchEvent(new Event('change', { bubbles: true }))
  const send = () => document.querySelector<HTMLButtonElement>('form button[type="submit"]')
  await settle(() => send()?.disabled === false && document.body.textContent!.includes('one.md'), 'the file')
  send()!.click()
  return net
}

const check = connectionZhCN.write.unknownCheck

it('an import whose answer never came is asked for again with its id, and is done', async () => {
  const net = await importWith(1)
  await settle(() => net.writes().length === 2 && document.body.textContent!.includes(t.import.doneTitle), 'the report')
  const [first, second] = net.writes()
  expect(first!.id).toBeTruthy()
  expect(second!.id).toBe(first!.id)
  expect(document.body.textContent).not.toContain(check)
})

it('an import that is never answered is not said to have failed, and asks to look first', async () => {
  const net = await importWith(Infinity)
  await settle(() => document.body.textContent!.includes(check), 'what became of it')
  expect(document.body.textContent).not.toContain(t.import.failed)
  expect(new Set(net.writes().map((w) => w.id)).size).toBe(1)
  expect(net.writes()).toHaveLength(2)
})

describe('a server that asks to wait', () => {
  const later = (seconds: string, once = true) =>
    m!.fx.fail(
      'POST',
      '/api/spaces/:space/import',
      429,
      { code: 'rate_limited' },
      { headers: { 'Retry-After': seconds }, ...(once ? { times: 1 } : {}) },
    )
  const open = async (names: string[]) => {
    m = await mount(null, {
      routes: [
        {
          path: '/s/:space/import',
          element: (
            <SidebarProvider>
              <ImportPage />
            </SidebarProvider>
          ),
        },
      ],
      entries: ['/s/default/import'],
      fixtures: { mode: 'single' },
    })
    const picker = () => document.querySelector<HTMLInputElement>('input[type="file"]')
    await settle(() => picker() !== null, 'the page')
    Object.defineProperty(picker()!, 'files', { value: names.map((n) => new File([`# ${n}`], n)) })
    picker()!.dispatchEvent(new Event('change', { bubbles: true }))
    const send = () => document.querySelector<HTMLButtonElement>('form button[type="submit"]')
    await settle(() => send()?.disabled === false && document.body.textContent!.includes(names[0]!), 'the files')
    return () => send()!.click()
  }
  const text = () => document.body.textContent!

  it('goes on by itself: no error, the progress as before, every file once', async () => {
    const send = await open(['one.md', 'two.md'])
    later('1')
    send()
    await settle(() => text().includes(t.import.progress(1, 2)), 'the progress')
    expect(text()).not.toContain(t.import.failed)
    await settle(() => text().includes(t.import.doneTitle), 'the report', 4000)
    expect(text()).toContain(t.import.totals(2, 0))
  })

  it('can be canceled while it waits: what is left can be started again', async () => {
    const send = await open(['one.md', 'two.md'])
    later('60', false)
    send()
    const cancel = () =>
      [...document.querySelectorAll('button')].find((b) => b.textContent === t.import.cancel && !b.disabled)
    await settle(() => cancel() !== undefined, 'the button')
    await click(cancel()!)
    await settle(() => !text().includes(t.import.progress(1, 2)), 'the end')
    expect(text()).not.toContain(t.import.failed)
    expect(text()).toContain('one.md')
    expect(document.querySelector<HTMLButtonElement>('form button[type="submit"]')!.disabled).toBe(false)
  })
})

describe('what was left out', () => {
  const LONG = '一个非常长的文件名'.repeat(12)
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ path: `资料/${LONG}-${String(i).padStart(3, '0')}.docx`, reason: 'words' }))
  const part = () => document.querySelector<HTMLElement>('[data-slot="import-skipped"]')!
  const rows = () => [...part().querySelectorAll('li')]
  const button = () => part().querySelector('button')
  const done = () => settle(() => document.body.textContent!.includes(t.import.doneTitle), 'the report')

  it('says why in the words of the interface, never in those of the server, and which page refers to it', async () => {
    await importWith(0, {
      skipped: [
        { path: 'a/b/plan.docx', code: 'file_type_not_allowed', reason: 'English', page: '旅行/计划.md' },
        { path: 'x.png', code: 'file_too_large', reason: 'English', limit: 8 << 20, page: 'x.markdown' },
        { path: 'y.md', code: 'page_too_large', reason: 'English', limit: 8 << 20 },
        { path: 'z.md', code: 'of_a_newer_server', reason: 'English' },
        { path: 'old.md', reason: 'English' },
      ],
    })
    await done()
    expect(rows().map((r) => r.textContent)).toEqual([
      `a/b/plan.docx${t.import.reasons.file_type_not_allowed} · ${t.import.usedIn('旅行/计划')}`,
      `x.png${t.import.reasons.file_too_large('8 MB')} · ${t.import.usedIn('x')}`,
      `y.md${t.import.reasons.page_too_large('8 MB')}`,
      `z.md${t.import.reasons.other}`,
      `old.md${t.import.reasons.other}`,
    ])
    expect(part().textContent).not.toContain('English')
    expect(button()).toBeNull()
  })

  it('has rows of one height without lines between them, a long name on one line', async () => {
    await importWith(0, { skipped: many(3) })
    await done()
    expect(part().querySelector('[class*="divide-"]')).toBeNull()
    for (const r of rows()) {
      expect(r.className).toMatch(/\bitems-center\b/)
      expect(r.className).toContain('min-h-12')
      // The folder, the name and the reason, each cut where it does not fit.
      expect(r.querySelectorAll('.truncate')).toHaveLength(3)
    }
  })

  it('shows a few of several hundred, and all of them on request in a box that scrolls under the title', async () => {
    await importWith(0, { skipped: many(200), skippedMore: 150 })
    await done()
    expect(part().querySelector('h3')!.textContent).toBe(t.import.skippedTitle(350))
    expect(part().textContent).toContain(t.import.skippedMore(150))
    expect(rows()).toHaveLength(5)
    expect(button()!.textContent).toBe(t.import.showAllSkipped(200))
    expect(button()!.getAttribute('aria-expanded')).toBe('false')
    await click(button())
    expect(rows()).toHaveLength(200)
    const box = part().querySelector<HTMLElement>('[data-slot="import-skipped-box"]')!
    expect(box.className).toContain('overflow-y-auto')
    const head = box.previousElementSibling!
    expect(head.className).toContain('pb-fade-under')
    box.scrollTop = 40
    box.dispatchEvent(new Event('scroll'))
    expect(head.hasAttribute('data-scrolled')).toBe(true)
    expect(button()!.textContent).toBe(t.import.showFewerSkipped)
    expect(button()!.getAttribute('aria-expanded')).toBe('true')
    await click(button())
    await settle(() => rows().length === 5, 'the few again')
  })
})
