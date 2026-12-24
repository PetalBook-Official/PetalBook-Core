// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Editor } from '@tiptap/react'
import { sharedSpace, type SpaceData } from '@/api/fixtures/data/model'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import PageEditor from '@/pages/PageEditor'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'

// One page of a space the person only reads that the page itself lets them edit (docs/api.md, "Editing in the space").

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

let space: SpaceData
let id = ''
async function open(by: 'nothing' | 'name') {
  m = await mount(null, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      space = sharedSpace(fx.data, 'owner')
      const made = fx.on(space.info.id)('POST', '/pages', { folder: '', meta: { title: 'Plan' }, body: 'Agenda\n' })
      id = (made.body as { id: string }).id
      Object.assign(space.info, { role: 'viewer', permissions: ['read'] })
      const me = fx.data.auth.users[0]!.id
      space.pageSharing = {
        [id]: {
          who: 'members',
          link: null,
          openers: [],
          people: by === 'name' ? [{ user: me, access: 'edit', at: 0, by: me }] : [],
        },
      }
      return [`/s/${space.info.id}/p/${id}`]
    },
    routes: [
      {
        path: '/s/:space/p/:id',
        element: (
          <SidebarProvider>
            <QuickCaptureProvider>
              <FileOpsProvider>
                <PageEditor />
              </FileOpsProvider>
            </QuickCaptureProvider>
          </SidebarProvider>
        ),
      },
    ],
  })
  await settle(() => !!document.querySelector('.ProseMirror'), 'the page')
}
const text = () => document.querySelector('.ProseMirror')!
const title = () => document.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${t.editor.titlePlaceholder}"]`)

describe('a page of a space that is only read', () => {
  it('is only read without more', async () => {
    await open('nothing')
    expect(text().getAttribute('contenteditable')).toBe('false')
  })

  it('is edited by who was added by name, with its title, and nothing else of the page', async () => {
    await open('name')
    await settle(() => text().getAttribute('contenteditable') === 'true', 'the editor')
    expect(title()?.readOnly).toBe(false)
    expect(document.body.textContent).not.toContain(t.editor.tagsPlaceholder)
    await act(async () => void (text() as unknown as { editor: Editor }).editor.commands.insertContentAt(1, 'New '))
    await act(
      async () =>
        void window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true })),
    )
    await settle(() => space.pages.find((p) => p.id === id)!.body.startsWith('New Agenda'), 'the save')
  })
})
