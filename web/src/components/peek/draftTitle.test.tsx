// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act, useRef } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import type { Editor } from '@tiptap/core'
import { typeText } from '@/markdown/testTyping'
import { usePageList } from '@/api/hooks'
import { sharedSpace } from '@/api/fixtures/data/model'
import { EditorHost } from '@/components/editor/EditorHost'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import { installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'

// A title typed into a new page is a draft for a couple of minutes before it is the file, and the listings beside the
// editor name the page by the draft's title for its author: the listing is read again once a draft that changes it is
// stored, and only then.

beforeAll(() => {
  installDomShims()
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect = () => new DOMRect()
  }
  document.elementFromPoint ??= () => null
})
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

// A listing of the folder, as the pages beside an editor name them, with the page in a peek.
function ListingWithPeek() {
  const { space = '' } = useParams()
  const navigate = useNavigate()
  const frameRef = useRef<HTMLDivElement>(null)
  const id = useSearchParams()[0].get('peek')
  const list = usePageList({ folder: 'Notes', pins: 'first' })
  const rows = list.data?.pages.flatMap((p) => [...(p.pinned ?? []), ...p.items]) ?? []
  return (
    <div>
      <ul data-testid="listing">
        {rows.map((p) => (
          <li key={p.id} data-id={p.id}>
            {p.label || t.list.blankPage}
          </li>
        ))}
      </ul>
      {id && (
        <div ref={frameRef} tabIndex={-1}>
          <EditorHost
            space={space}
            id={id}
            frame={{
              kind: 'peek',
              frameRef,
              onClose: () => {},
              onExpand: () => void navigate(`/s/${space}/p/${id}`),
              onOpenPage: () => {},
            }}
          />
        </div>
      )}
    </div>
  )
}

let space = ''
let blank = ''

async function openBlankPage() {
  m = await mount(null, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      space = sharedSpace(fx.data, 'editor').info.id
      const owner = fx.on(space) as (method: string, path: string, body?: unknown) => { body: { id: string } }
      owner('POST', '/pages', { folder: 'Notes', meta: { title: '旧页' }, body: '旧的正文' })
      blank = owner('POST', '/pages', { folder: 'Notes', meta: {}, body: '' }).body.id
      return [`/s/${space}/list?peek=${blank}`]
    },
    routes: [
      {
        path: '/s/:space/list',
        element: (
          <SidebarProvider>
            <QuickCaptureProvider>
              <FileOpsProvider>
                <ListingWithPeek />
              </FileOpsProvider>
            </QuickCaptureProvider>
          </SidebarProvider>
        ),
      },
    ],
  })
  await settle(() => document.querySelector('.pb-prose') !== null && row() === t.list.blankPage, 'the blank page')
}

const row = () => document.querySelector(`[data-testid="listing"] [data-id="${blank}"]`)?.textContent ?? null
const count = (method: string, path: RegExp) =>
  m!.requests.filter((r) => r.method === method && path.test(r.url.split('?')[0])).length
const listings = () => count('GET', new RegExp(`/spaces/${space}/pages$`))
const drafts = () => count('PUT', new RegExp(`/pages/${blank}/draft$`))
const titleField = () =>
  document.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${t.editor.titlePlaceholder}"]`)!

describe('the title typed into a new page', () => {
  it('names it in the listing once its draft is stored, before the file has it', async () => {
    await openBlankPage()
    await type(titleField(), '新的标题')
    await settle(() => drafts() === 1, 'the draft stored')
    const stored = Date.now()
    await settle(() => row() === '新的标题', 'the typed title in the listing')
    expect(Date.now() - stored).toBeLessThan(2000)
    expect(count('POST', new RegExp(`/pages/${blank}/commit$`))).toBe(0)
  })

  it('reads the listing again only when what is stored changes the name', async () => {
    await openBlankPage()
    await type(titleField(), '名字')
    await settle(() => row() === '名字', 'the typed title in the listing')
    const read = listings()
    // The body changes, the name does not: the next draft is stored and the listing is left alone.
    await act(async () => {
      const editor = (document.querySelector('.pb-prose') as unknown as { editor: Editor }).editor
      editor.commands.focus('end')
      typeText(editor, '正文')
    })
    await settle(() => drafts() === 2, 'the second draft stored')
    await act(async () => new Promise((r) => setTimeout(r, 300)))
    expect(listings()).toBe(read)
    expect(row()).toBe('名字')
  })
})
