// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sharedSpace } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { draftRef } from '@/editor/draftStore'
import PageEditor from '@/pages/PageEditor'
import { t } from '@/i18n'
import { tsh } from '@/i18n/sharing'
import { byText, click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'

// A page that is gone while the person's own text of it was not saved (docs/api.md, "Drafts").

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())
let app: FxMounted | undefined
afterEach(async () => {
  await app?.unmount()
  app = undefined
})

const GONE = '01GONEPAGE'
let space: ReturnType<typeof sharedSpace>

async function open(role: 'editor' | 'viewer', { server = true, local = '' } = {}) {
  app = await mount(null, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      space = sharedSpace(fx.data, role)
      if (server)
        space.orphans = {
          [GONE]: {
            version: 'v1',
            baseRev: 'old',
            meta: { id: GONE, title: '验收安排', created: '2026-01-01' },
            body: '服务器上的文字',
            updated: Date.now(),
            first: Date.now(),
          },
        }
      if (local) {
        const ref = draftRef(fx.data.auth.signedIn!, space.info.id, GONE)
        localStorage.setItem(
          `pb.draft.${ref}`,
          JSON.stringify({
            v: 1,
            id: ref,
            baseRev: 'old',
            fields: { title: '验收安排', subtitle: '', source: [], tags: [] },
            bodyText: local,
            savedAt: Date.now(),
            token: 'tk',
            held: 'v1',
          }),
        )
      }
      return [`/s/${space.info.id}/p/${GONE}`]
    },
    routes: [
      {
        path: '/s/:space/p/:id',
        element: (
          <SidebarProvider>
            <PageEditor />
          </SidebarProvider>
        ),
      },
    ],
  })
  await settle(() => document.body.textContent!.includes(t.editor.notFound), 'the page')
}
const kept = () => document.querySelectorAll('[data-slot="kept-text"]')
const made = () => space.pages.find((p) => p.meta.title === '验收安排')

describe('a deleted page with unsaved text', () => {
  it('offers the server text as a new page, and then gives the draft up', async () => {
    await open('editor')
    await settle(() => kept().length === 1, 'the text')
    expect(document.body.textContent).toContain(t.editor.keptTitle)
    expect(document.body.textContent).toContain('服务器上的文字')
    await click(byText('button', t.editor.recover))
    await settle(() => !space.orphans![GONE], 'the draft given up')
    expect(made()!.body).toBe('服务器上的文字')
    expect(made()!.id).not.toBe(GONE)
  })

  it('takes what this device never sent over the server text, in one card', async () => {
    await open('editor', { local: '此设备上更新的文字' })
    await settle(() => kept().length === 1, 'the text')
    expect(document.body.textContent).toContain(t.editor.recoverTitle)
    expect(document.body.textContent).not.toContain('服务器上的文字')
    await click(byText('button', t.editor.recover))
    await settle(() => !space.orphans![GONE], 'the draft given up')
    expect(made()!.body).toBe('此设备上更新的文字')
  })

  it('lets somebody who may not write copy the text, and keeps the draft', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    await open('viewer')
    await settle(() => kept().length === 1, 'the text')
    expect(byText('button', t.editor.recover)).toBeFalsy()
    await click(byText('button', tsh.copyText))
    expect(writeText).toHaveBeenCalledWith('验收安排\n\n服务器上的文字')
    expect(space.orphans![GONE]).toBeDefined()
  })

  it('says no more than that it is gone where there is no text', async () => {
    await open('editor', { server: false })
    expect(kept()).toHaveLength(0)
  })
})
