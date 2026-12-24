// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import type { Editor } from '@tiptap/react'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { foreignSpace } from '@/api/fixtures/data/scenes'
import type { SpaceData } from '@/api/fixtures/data/model'
import { SpaceGate } from '@/components/layout/SpaceGate'
import { TenantProvider } from '@/components/layout/TenantProvider'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tps } from '@/i18n/pageSharing'
import { tsh } from '@/i18n/sharing'
import { t } from '@/i18n'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'

// A page edited by somebody who has only that page (docs/api.md, "Editing a page that is shared").

beforeAll(installDomShims)
// Its code is read when a page can first be edited: not within the wait of the first test.
beforeAll(() => import('./SharedEditor').then(() => undefined))
beforeEach(() => localStorage.clear())
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const PAGE = '01FPLAN001'
const OTHER = '01FPLAN002'
let space: SpaceData

async function show(access: 'read' | 'edit' = 'edit', byLink = false) {
  m = await mount(null, {
    signIn: true,
    routes: [
      {
        path: '/s/:space',
        element: (
          <TenantProvider>
            <SidebarProvider>
              <SpaceGate />
            </SidebarProvider>
          </TenantProvider>
        ),
        children: [{ path: 'p/:id', element: <p>editor</p> }],
      },
    ],
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      const me = fx.data.auth.users.find((u) => u.username === MOCK_ADMIN.username)!
      Object.assign(me, { siteAdmin: false, role: 'member', permissions: [] })
      space = foreignSpace(fx, 'Layoffs 2027')
      const page = { folder: '', updated: 0 }
      space.pages.push({
        ...page,
        id: PAGE,
        file: 'Plan.md',
        meta: { title: 'Plan' },
        body: `Agenda [x](/p/${OTHER})`,
      })
      space.pages.push({ ...page, id: OTHER, file: 'Other.md', meta: { title: 'Other' }, body: 'words' })
      space.pageSharing = {
        [PAGE]: { who: 'members', link: null, openers: [], people: [{ user: me.id, access, at: 0, by: me.id }] },
      }
      if (byLink)
        space.pageSharing[PAGE] = {
          who: 'signedIn',
          access,
          link: { id: '01FLINK001', key: 'k', ends: null },
          openers: [{ user: me.id, at: 0, link: '01FLINK001', blocked: false }],
        }
      return [`/s/${space.info.id}/p/${PAGE}`]
    },
  })
  await settle(() => text().includes('Agenda'), 'the page')
}
const text = () => document.body.textContent ?? ''
const body = () => space.pages.find((p) => p.id === PAGE)!.body
const editor = () => (document.querySelector('.ProseMirror') as unknown as { editor: Editor }).editor
const add = (words: string) => act(async () => void editor().commands.insertContentAt(1, words))
const writes = () => m!.requests.filter((r) => r.method !== 'GET' && r.url.includes('/shared/'))
const save = () =>
  act(
    async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true })),
  )
const access = () => space.pageSharing![PAGE].people![0]

describe('a shared page that can be edited', () => {
  it('saves what is typed on the routes of the page, and keeps the links it does not name', async () => {
    await show()
    await settle(() => !!document.querySelector('.ProseMirror[contenteditable="true"]'), 'the editor')
    await add('New ')
    await save()
    await settle(() => body().startsWith('New Agenda'), 'the save')
    expect(body()).toContain(`(/p/${OTHER})`)
    expect(writes().length).toBeGreaterThan(0)
    expect(m!.requests.some((r) => r.url.includes(`/spaces/${space.info.id}/pages`))).toBe(false)
    expect(text()).not.toContain('Layoffs')
  })

  it('gives the title only to who was added by name, and is only text to a reader', async () => {
    await show()
    expect(document.querySelector('textarea')).not.toBeNull()
    await m!.unmount()
    await show('edit', true)
    expect(document.querySelector('[data-slot="shared-editor"]')).not.toBeNull()
    expect(document.querySelector('textarea')).toBeNull()
    await m!.unmount()
    await show('read')
    expect(document.querySelector('[data-slot="shared-editor"]')).toBeNull()
  })

  it('stays with the text when the access becomes reading, and offers to copy it', async () => {
    await show()
    access().access = 'read'
    await add('Mine ')
    await save()
    await settle(() => text().includes(tps.editing.toReadText), 'the notice')
    expect(text()).toContain('Mine Agenda')
    expect(text()).toContain(tsh.copyText)
    expect(body()).not.toContain('Mine')
  })

  it('is taken off the screen when the access is gone, and what was not saved can still be copied', async () => {
    await show()
    space.pageSharing![PAGE].people = []
    await add('Mine ')
    await save()
    await settle(() => text().includes(tps.reader.goneTitle), 'the notice')
    expect(document.querySelector('.ProseMirror')).toBeNull()
    expect(text()).toContain(tsh.copyText)
  })

  it('merges with what somebody else saved, or asks', async () => {
    await show()
    const p = space.pages.find((x) => x.id === PAGE)!
    await add('Mine ')
    p.body = `Theirs [x](/p/${OTHER})`
    p.updated++
    await save()
    await settle(() => !!document.querySelector('[role="alertdialog"],[role="dialog"]'), 'the question')
    expect(text()).toContain(t.conflict.title)
    expect(body()).toContain('Theirs')
  })
})
