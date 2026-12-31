// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import type { FixtureData } from '@/api/fixtures/data/model'
import { sharedSpace } from '@/api/fixtures/data/model'
import type { KeptReason, Problem } from '@/api/types'
import { SidebarProvider } from '@/components/ui/sidebar'
import { ct } from '@/i18n/checks'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import CheckPage from './CheckPage'

// The files no page refers to on the check page: the group, the dialog that removes them after a preview and a second
// question, and the list of what was removed, against the fixture server.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  toast.dismiss()
  await m?.unmount()
  m = undefined
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/s/:space/check" element={<CheckPage />} />
    </Routes>
  </SidebarProvider>
)

const DAY = 86_400_000
const file = (path: string, bytes: number, ageDays = 40): Problem => ({
  kind: 'unreferenced_attachment',
  path,
  message: 'No page refers to this file.',
  rev: '',
  detail: { path, bytes, since: new Date(Date.now() - ageDays * DAY).toISOString() },
  fix: null,
})
const scene =
  (keeps: Record<string, KeptReason> = {}) =>
  (d: FixtureData) => {
    d.spaces[0].checks.push(
      file('assets/p1/photo.png', 2048, 40),
      file('assets/p1/big file.pdf', 5 * 1024 * 1024, 9),
      file('assets/p2/old.png', 300, 100),
    )
    d.spaces[0].attachmentKeeps = keeps
  }

const text = () => document.body.textContent ?? ''
const dialog = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const confirmDialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
const buttonIn = (root: ParentNode | null | undefined, label: string) =>
  [...(root?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === label)
const boxFor = (path: string) =>
  document.querySelector<HTMLInputElement>(
    `[data-attachment="${path}"] input[type="checkbox"], [data-removed="${path}"] input[type="checkbox"]`,
  )
const calls = (suffix: string) =>
  m!.requests
    .filter((r) => r.method === 'POST' && r.url.endsWith(suffix))
    .map((r) => JSON.parse(r.body!) as Record<string, unknown>)

async function open(data: (d: FixtureData) => void = scene()) {
  m = await mount(routes, { entries: ['/s/default/check'], fixtures: { mode: 'single', data } })
  await settle(() => document.querySelector('section[data-kind]') !== null || text().includes(ct.empty), 'the page')
}

describe('the files no page refers to, on the check page', () => {
  it('links a file that can only be saved as a download, without a window that would stay empty', async () => {
    await open((d) => void d.spaces[0].checks.push(file('assets/p1/report-0123abcd.docx', 300)))
    const link = document.querySelector<HTMLAnchorElement>('li[data-path="assets/p1/report-0123abcd.docx"] a')!
    expect(link.hasAttribute('download')).toBe(true)
    expect(link.target).toBe('')
  })

  it('lists each with its size and age, as a link to the file, and offers the review and the removed list to those who manage', async () => {
    await open()
    const group = document.querySelector('section[data-kind="unreferenced_attachment"]')!
    expect(group.textContent).toContain(ct.kinds.unreferenced_attachment.title)
    const rows = [...group.querySelectorAll<HTMLElement>('li[data-problem]')]
    expect(rows.map((r) => r.dataset.path)).toEqual([
      'assets/p1/photo.png',
      'assets/p1/big file.pdf',
      'assets/p2/old.png',
    ])
    expect(rows[0].textContent).toContain('2 KB')
    expect(rows[0].textContent).toContain(ct.attachments.age(40))
    expect(rows[1].textContent).toContain('5 MB')
    expect(rows[0].querySelector('a')?.getAttribute('href')).toBe('/api/spaces/default/files/assets/p1/photo.png')
    // A picture is shown in a window of its own; a file that can only be saved is saved from here.
    expect(rows[0].querySelector('a')?.target).toBe('_blank')
    expect(document.querySelector('[data-review-attachments]')).not.toBeNull()
    expect(document.querySelector('[data-removed-attachments]')).not.toBeNull()
    // Not errors: the header's total of problems leaves them out, and the group keeps its own count.
    expect(document.querySelector('h1')?.parentElement?.textContent).toContain(ct.summary(0))
    expect(group.querySelector('h2')?.textContent).toContain('3')
  })

  it('shows neither button to someone who may only read', async () => {
    m = await mount(routes, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => sharedSpace(d, 'viewer').checks.push(file('assets/p1/photo.png', 2048)),
      },
      entries: () => {
        localStorage.setItem('pb.space', '01FSHARE1')
        return ['/s/01FSHARE1/check']
      },
    })
    await settle(() => document.querySelector('li[data-problem]') !== null, 'the list')
    expect(document.querySelector('[data-review-attachments]')).toBeNull()
    expect(document.querySelector('[data-removed-attachments]')).toBeNull()
  })
})

describe('the review dialog', () => {
  it('starts with nothing chosen, previews the choice with a dry run, asks again, and then removes exactly what was previewed', async () => {
    await open(scene({ 'assets/p2/old.png': 'referenced' }))
    await click(document.querySelector('[data-review-attachments]'))
    await settle(() => dialog('cleanup-dialog') !== null && boxFor('assets/p1/photo.png') !== null, 'the dialog')
    const box = (p: string) => boxFor(p)!
    // Nothing is chosen, and the preview cannot be asked for.
    expect(['assets/p1/photo.png', 'assets/p1/big file.pdf', 'assets/p2/old.png'].map((p) => box(p).checked)).toEqual([
      false,
      false,
      false,
    ])
    expect(buttonIn(dialog('cleanup-dialog'), ct.attachments.dialog.preview)?.disabled).toBe(true)
    expect(dialog('cleanup-dialog')?.textContent).toContain('2 KB')
    expect(dialog('cleanup-dialog')?.textContent).toContain(ct.attachments.age(100))

    await click(box('assets/p1/photo.png'))
    await click(box('assets/p2/old.png'))
    await settle(
      () => dialog('cleanup-selected')?.textContent === ct.attachments.dialog.selected(2, '2.3 KB'),
      'the count',
    )
    await click(buttonIn(dialog('cleanup-dialog'), ct.attachments.dialog.preview))
    await settle(() => dialog('cleanup-preview') !== null, 'the preview')
    // The preview is the server's dry run, and nothing was removed by it.
    expect(calls('/attachments/cleanup')).toEqual([
      { paths: ['assets/p1/photo.png', 'assets/p2/old.png'], dryRun: true },
    ])
    expect(m!.fx.data.spaces[0].checks).toHaveLength(3)
    const preview = dialog('cleanup-preview')!
    expect(preview.textContent).toContain(ct.attachments.dialog.willRemove(1, '2 KB'))
    expect(preview.querySelector('[data-will-remove="assets/p1/photo.png"]')).not.toBeNull()
    // What the server will keep is there with its reason.
    expect(preview.querySelector('[data-kept="assets/p2/old.png"]')?.textContent).toContain(
      ct.attachments.reasons.referenced,
    )

    // A first press asks; a no sends nothing.
    await click(buttonIn(dialog('cleanup-dialog'), ct.attachments.dialog.remove(1)))
    await settle(() => confirmDialog() !== null, 'the question')
    expect(confirmDialog()?.textContent).toContain(ct.attachments.confirm.help(1, '2 KB'))
    await click(buttonIn(confirmDialog(), ct.attachments.confirm.cancel))
    await settle(() => confirmDialog() === null, 'the question closed')
    expect(calls('/attachments/cleanup')).toHaveLength(1)
    // A yes sends the paths of the preview, no dry run.
    await click(buttonIn(dialog('cleanup-dialog'), ct.attachments.dialog.remove(1)))
    await settle(() => confirmDialog() !== null, 'the question again')
    await click(buttonIn(confirmDialog(), ct.attachments.confirm.confirm))
    await settle(() => dialog('cleanup-result') !== null, 'the result')
    expect(calls('/attachments/cleanup')[1]).toEqual({ paths: ['assets/p1/photo.png'] })
    const result = dialog('cleanup-result')!
    expect(result.textContent).toContain(ct.attachments.result.removed(1, '2 KB'))
    // What the preview said would stay was not sent.
    expect(result.querySelector('[data-kept]')).toBeNull()
    // The file is gone from the check page's list, behind the dialog.
    await settle(
      () => document.querySelector('li[data-problem][data-path="assets/p1/photo.png"]') === null,
      'the list read again',
    )
    expect(document.querySelectorAll('li[data-problem]')).toHaveLength(2)
    await click(buttonIn(dialog('cleanup-dialog'), ct.attachments.dialog.done))
    await settle(() => dialog('cleanup-dialog') === null, 'the dialog closed')
  })

  it('selects all and none, and says when nothing can be removed after the server looked again', async () => {
    await open(
      scene({ 'assets/p1/photo.png': 'recent', 'assets/p1/big file.pdf': 'recent', 'assets/p2/old.png': 'invalid' }),
    )
    await click(document.querySelector('[data-review-attachments]'))
    await settle(() => boxFor('assets/p1/photo.png') !== null, 'the dialog')
    await click(buttonIn(dialog('cleanup-dialog'), ct.attachments.dialog.selectAll))
    expect(
      ['assets/p1/photo.png', 'assets/p1/big file.pdf', 'assets/p2/old.png'].every((p) => boxFor(p)!.checked),
    ).toBe(true)
    await click(buttonIn(dialog('cleanup-dialog'), ct.attachments.dialog.selectNone))
    expect(boxFor('assets/p1/photo.png')!.checked).toBe(false)
    await click(buttonIn(dialog('cleanup-dialog'), ct.attachments.dialog.selectAll))
    await click(buttonIn(dialog('cleanup-dialog'), ct.attachments.dialog.preview))
    await settle(() => dialog('cleanup-preview') !== null, 'the preview')
    expect(dialog('cleanup-preview')?.textContent).toContain(ct.attachments.dialog.nothingToRemove)
    expect(buttonIn(dialog('cleanup-dialog'), ct.attachments.dialog.remove(0))?.disabled).toBe(true)
    expect(dialog('cleanup-preview')?.querySelectorAll('[data-kept]')).toHaveLength(3)
    // Back to the choice.
    await click(buttonIn(dialog('cleanup-dialog'), ct.attachments.dialog.back))
    await settle(() => boxFor('assets/p1/photo.png') !== null, 'the choice again')
  })

  it('says so when no file is left to clean up', async () => {
    await open((d) => {
      d.spaces[0].checks.push(file('assets/p1/photo.png', 10))
    })
    await click(document.querySelector('[data-review-attachments]'))
    await settle(() => boxFor('assets/p1/photo.png') !== null, 'the dialog')
    // Someone else removed it meanwhile.
    m!.fx.data.spaces[0].checks.length = 0
    await click(buttonIn(dialog('cleanup-dialog'), ct.attachments.dialog.close))
    await settle(() => dialog('cleanup-dialog') === null, 'closed')
    await click(document.querySelector('[data-removed-attachments]'))
    await settle(() => dialog('removed-empty') !== null, 'the removed list')
  })
})

describe('the list of what was removed', () => {
  it('lists what a clean-up removed, puts chosen files back, and they are listed again as unreferenced', async () => {
    await open(scene())
    // Remove two of them through the API as the dialog would.
    m!.fx.call('POST', '/api/spaces/default/attachments/cleanup', {
      paths: ['assets/p1/photo.png', 'assets/p2/old.png'],
    })
    await click(document.querySelector('[data-removed-attachments]'))
    await settle(() => boxFor('assets/p1/photo.png') !== null && dialog('removed-dialog') !== null, 'the list')
    const list = dialog('removed-dialog')!
    expect(list.querySelectorAll('[data-removed]')).toHaveLength(2)
    expect(list.textContent).toContain('2 KB')
    expect(list.textContent).toContain('Olive')
    expect(buttonIn(list, ct.attachments.removed.restoreNone)?.disabled).toBe(true)
    await click(boxFor('assets/p2/old.png'))
    await click(buttonIn(list, ct.attachments.removed.restore(1)))
    await settle(() => boxFor('assets/p2/old.png') === null, 'the file restored')
    expect(calls('/attachments/restore')).toEqual([{ paths: ['assets/p2/old.png'] }])
    await settle(() => text().includes(ct.attachments.removed.restored(1)), 'the notice')
    await click(buttonIn(list, ct.attachments.dialog.close))
    await settle(() => dialog('removed-dialog') === null, 'closed')
    await settle(
      () => document.querySelector('li[data-problem][data-path="assets/p2/old.png"]') !== null,
      'listed again',
    )
  })

  it('says so when a file is there again (409): nothing is restored and the list is read again', async () => {
    await open(scene())
    m!.fx.call('POST', '/api/spaces/default/attachments/cleanup', { paths: ['assets/p2/old.png'] })
    await click(document.querySelector('[data-removed-attachments]'))
    await settle(() => boxFor('assets/p2/old.png') !== null, 'the list')
    // A file is at the path again by the time the restore comes.
    m!.fx.data.spaces[0].checks.push(file('assets/p2/old.png', 300))
    await click(boxFor('assets/p2/old.png'))
    await click(buttonIn(dialog('removed-dialog'), ct.attachments.removed.restore(1)))
    await settle(() => text().includes(ct.attachments.removed.exists), 'the message')
  })
})

describe('removing files that are kept on the server', () => {
  const at = (assets: 'space' | 'disk') => (d: FixtureData) => {
    scene()(d)
    d.spaces[0].info.storage = { cache: 'local', assets, remote: null }
  }
  async function ask(assets: 'space' | 'disk') {
    await open(at(assets))
    await click(buttonIn(document, ct.attachments.review))
    await settle(() => boxFor('assets/p1/photo.png') !== null, 'the files')
    await click(boxFor('assets/p1/photo.png'))
    await click(buttonIn(dialog('cleanup-dialog'), ct.attachments.dialog.preview))
    await settle(() => dialog('cleanup-preview') !== null, 'the preview')
    await click(buttonIn(dialog('cleanup-dialog'), ct.attachments.dialog.remove(1)))
    await settle(() => confirmDialog() !== null, 'the question')
    return confirmDialog()!.textContent!
  }

  it('says that they are deleted for good after 30 days, from old versions too', async () => {
    expect(await ask('disk')).toContain(ct.attachments.confirm.helpGone(1, '2 KB'))
  })

  it('says of files of the space only what it said before', async () => {
    expect(await ask('space')).toContain(ct.attachments.confirm.help(1, '2 KB'))
  })
})
