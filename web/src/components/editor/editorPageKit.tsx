// Test helpers for the whole page editor: the page mounted as it is in the app, over the fixture server, with a page
// of the given text in a space someone else owns, in which the signed-in person has the given role.

import type { Editor } from '@tiptap/core'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import PageEditor from '@/pages/PageEditor'
import { sharedSpace } from '@/api/fixtures/data/model'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'

let mounted: FxMounted | undefined

// What a test file does once, before its tests: the shims the page asks for, and what jsdom lacks of layout.
export function installPageShims() {
  installDomShims()
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect = () => new DOMRect()
  }
  document.elementFromPoint ??= () => null
}

export async function openEditorPage(
  body: string,
  role: 'owner' | 'editor' | 'viewer' = 'editor',
  meta: Record<string, unknown> = {},
  // Who last committed the page and how long ago, as the server says; none: the page is not committed yet.
  committed?: { name: string; agoMs: number },
  // Changes the space before the page is made (what the layers above allow, how it is published).
  prepare?: (space: ReturnType<typeof sharedSpace>) => void,
  // Changes it after the page is made (what the person may no longer write).
  after?: (space: ReturnType<typeof sharedSpace>, fx: FxMounted['fx']) => void,
) {
  mounted = await mount(null, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      const shared = sharedSpace(fx.data, role)
      prepare?.(shared)
      const space = shared.info.id
      const page = fx.on(space)('POST', '/pages', { folder: 'Notes', meta: { title: '当前页', ...meta }, body })
        .body as {
        id: string
      }
      if (committed) {
        shared.pages.find((p) => p.id === page.id)!.editor = { name: committed.name, at: Date.now() - committed.agoMs }
      }
      after?.(shared, fx)
      return [`/s/${space}/p/${page.id}`]
    },
    routes: [
      // The print view is its own page in the app (App.tsx); here it is only the address that is reached.
      { path: '/s/:space/p/:id/print', element: <div data-slot="print-route" /> },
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
  await settle(() => document.querySelector('.pb-prose') !== null, 'the editor')
}

// The fixture server and the requests of the page that is mounted.
export const mountedPage = () => mounted!

export async function closeEditorPage() {
  await mounted?.unmount()
  mounted = undefined
}

export const bodyEl = () => document.querySelector<HTMLElement>('.pb-prose')!
export const editorOf = () => (bodyEl() as unknown as { editor: Editor }).editor
