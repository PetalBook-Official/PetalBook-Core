// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import type { Editor } from '@tiptap/react'
import type { FixtureServer } from '@/api/fixtures/server'
import { revOf } from '@/api/fixtures/routes/files'
import { foreignSpace } from '@/api/fixtures/data/scenes'
import type { SpaceData } from '@/api/fixtures/data/model'
import { keys } from '@/api/hooks'
import type { SessionInfo } from '@/api/types'
import { draftRefFor, draftStoreFor, sharedDraftId } from '@/editor/draftStore'
import { fieldsOf } from '@/editor/saveController'
import { keepLinkTarget } from '@/lib/linkKey'
import { tsh } from '@/i18n/sharing'
import { tgu } from '@/i18n/guests'
import { tps } from '@/i18n/pageSharing'
import LinkPage from '@/pages/shared/LinkPage'
import { GUEST } from './guestPlace'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'

// A page edited without an account (docs/api.md, "Editing without signing in").

beforeAll(installDomShims)
beforeAll(() => {
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect ??= () => new DOMRect()
})
beforeAll(() => import('./SharedEditor').then(() => undefined))
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})
let m: FxMounted | undefined
afterEach(async () => {
  vi.restoreAllMocks()
  await m?.unmount()
  m = undefined
  window.history.replaceState(null, '', '/')
})

const PAGE = '01FPLAN001'
const LINK = { id: '01FLINK001', key: 'k3yk3yk3yk3yk3yk3yk3y_', ends: null }
let space: SpaceData
let fx: FixtureServer

async function show(before?: () => void, access: 'read' | 'edit' = 'edit') {
  m = await mount(null, {
    signIn: false,
    fixtures: { mode: 'accounts' },
    routes: [
      { path: '/l/:link', element: <LinkPage /> },
      { path: '/login', element: <p>sign-in page</p> },
    ],
    entries: (server) => {
      fx = server
      fx.data.admin.settings.find((s) => s.key === 'sharing.guestEdit')!.site.value = true
      space = foreignSpace(fx, 'Layoffs 2027')
      space.pages.push({ id: PAGE, folder: '', file: 'Plan.md', meta: { title: 'Plan' }, body: 'Agenda', updated: 0 })
      space.pageSharing = { [PAGE]: { who: 'anyone', access, link: LINK, openers: [] } }
      before?.()
      window.history.replaceState(null, '', `/l/${LINK.id}#${LINK.key}`)
      return [`/l/${LINK.id}`]
    },
  })
  if (space.pages.some((p) => p.id === PAGE)) await settle(() => text().includes('Agenda'), 'the page')
}
const text = () => document.body.textContent ?? ''
const says = (words: string) => settle(() => text().includes(words), words)
const button = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('button')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === label,
  )
const open = () => !!document.querySelector('.ProseMirror[contenteditable="true"]')
const editor = () => (document.querySelector('.ProseMirror') as unknown as { editor: Editor }).editor
const add = (words: string) => act(async () => void editor().commands.insertContentAt(1, words))
const sent = (path: string) => m!.requests.filter((r) => r.method !== 'GET' && r.url.includes(path))
const save = () =>
  act(
    async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true })),
  )
const start = async () => {
  await click(button(tgu.page.edit)!)
  await settle(open, 'the editor')
}
const keep = (body: string) => {
  const p = space.pages.find((x) => x.id === PAGE)!
  space.drafts[PAGE] = { version: 'v1', baseRev: revOf(p), meta: { ...p.meta }, body, updated: 0, first: 0 }
}

describe('a page that anyone with the link can edit', () => {
  it('is read until they ask to edit it, and only its text is changed', async () => {
    await show()
    expect(open()).toBe(false)
    expect(sent('/guest')).toHaveLength(0)
    await start()
    expect(document.querySelector('input[type="file"]')).toBeNull()
    await add('Hello ')
    await save()
    await settle(() => space.drafts[PAGE]?.body.trim() === 'Hello Agenda', 'the stored text')
    // The server writes the page; neither a version nor the title is theirs.
    expect(sent('/commit')).toHaveLength(0)
    expect(sent(`/shared/${space.info.id}/${PAGE}`).every((r) => /\/(guest|draft)$/.test(r.url.split('?')[0]))).toBe(
      true,
    )
  })

  it('has no such button while it can only be read', async () => {
    await show(undefined, 'read')
    expect(button(tgu.page.edit)).toBeUndefined()
  })

  it('asks the question first where the server wants an answer, and again after a wrong one', async () => {
    await show(() => void (fx.data.guests.asks = true))
    await click(button(tgu.page.edit)!)
    await says(tgu.page.question.title)
    const field = () => document.querySelector<HTMLInputElement>('[role="dialog"] input')!
    await type(field(), 'rose')
    await click(button(tgu.page.question.confirm)!)
    await says(tgu.page.question.wrong)
    expect(open()).toBe(false)
    expect(field().value).toBe('')
    await type(field(), 'petal')
    await click(button(tgu.page.question.confirm)!)
    await settle(open, 'the editor')
    await settle(() => !document.querySelector('[role="dialog"]'), 'the question to go')
  })

  it('says that no more can edit, and stays readable', async () => {
    await show(() => void (fx.data.guests.refuses = 'page'))
    await click(button(tgu.page.edit)!)
    await says(tgu.page.limit.place)
    expect(text()).toContain('Agenda')
    expect(open()).toBe(false)
  })

  it('goes on by itself with what was typed and not written yet', async () => {
    await show(() => keep('Hello Agenda'))
    await settle(() => open() && text().includes('Hello Agenda'), 'their text')
    expect(sent('/guest')).toHaveLength(1)
  })

  it('puts no question by itself', async () => {
    await show(() => {
      fx.data.guests.asks = true
      keep('Hello Agenda')
    })
    await settle(() => sent('/guest').length === 1, 'the try')
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(button(tgu.page.edit)).toBeDefined()
  })

  it('asks again when the place was given away, and then saves what was typed', async () => {
    await show()
    await start()
    fx.data.guests = { asks: true, refuses: '', places: [] }
    await add('Hello ')
    await save()
    await says(tgu.page.question.title)
    await type(document.querySelector<HTMLInputElement>('[role="dialog"] input')!, 'petal')
    await click(button(tgu.page.question.confirm)!)
    await settle(() => space.drafts[PAGE]?.body.trim() === 'Hello Agenda', 'the stored text')
  })

  it('turned to reading keeps what was typed, to be copied', async () => {
    await show()
    await start()
    space.pageSharing![PAGE].access = 'read'
    await add('Hello ')
    await save()
    await says(tps.editing.toReadText)
    expect(button(tsh.copyText)).toBeDefined()
    expect(open()).toBe(false)
  })

  const stored = async (words = 'Hello ') => {
    await add(words)
    await save()
    await settle(() => space.drafts[PAGE]?.body.trim() === `${words}Agenda`, 'the stored text')
  }
  const look = () => act(async () => void document.dispatchEvent(new Event('visibilitychange')))
  const reads = async () => {
    await act(async () => void (await m!.qc.refetchQueries({ queryKey: ['shared', 'state'] })))
    await settle(() => !open(), 'reading')
  }

  it('gives back what was stored when it ends before the server wrote it', async () => {
    await show()
    await start()
    await stored()
    space.pageSharing![PAGE].access = 'read'
    await reads()
    await says(tgu.page.held)
    await look()
    await says(tgu.page.held)
    const copied = vi.fn<(text: string) => Promise<void>>(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: copied }, configurable: true })
    await click(button(tsh.copyText)!)
    await settle(() => copied.mock.calls.length > 0, 'the copy')
    expect(copied.mock.calls[0]![0]).toContain('Hello')
  })

  it('asks a guest who can only read nothing about a conflict', async () => {
    await show()
    await start()
    await stored()
    space.pageSharing![PAGE].access = 'read'
    const p = space.pages.find((x) => x.id === PAGE)!
    p.body = 'Another agenda'
    await reads()
    await says(tps.editing.toReadText)
    await act(async () => void (await new Promise((r) => setTimeout(r, 200))))
    expect(document.querySelector('[role="dialog"], [role="alertdialog"]')).toBeNull()
    const copied = vi.fn<(text: string) => Promise<void>>(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: copied }, configurable: true })
    await click(button(tsh.copyText)!)
    await settle(() => copied.mock.calls.length > 0, 'the copy')
    expect(copied.mock.calls[0]![0]).toContain('Hello')
    expect(space.drafts[PAGE]?.body).toContain('Hello')
  })

  it('offers it to who comes back to a page that they can only read by now', async () => {
    await show(() => keep('Hello Agenda'), 'read')
    await says(tgu.page.held)
    expect(button(tsh.copyText)).toBeDefined()
  })

  it('offers what was stored when the page goes while it is edited', async () => {
    await show()
    await start()
    await stored()
    space.pages = space.pages.filter((p) => p.id !== PAGE)
    await act(async () => void (await m!.qc.refetchQueries({ queryKey: ['shared', 'state'] })))
    await says(tps.editing.lostText)
    expect(button(tsh.copyText)).toBeDefined()
  })

  it('offers what never reached the server when the page is gone', async () => {
    await show(() => {
      draftStoreFor(draftRefFor(GUEST, space.info.id, sharedDraftId(PAGE))).write({
        token: 'x',
        baseRev: 'r',
        savedAt: 1,
        fields: fieldsOf({ title: 'Plan' }),
        bodyText: 'Hello Agenda',
      })
      space.pages = space.pages.filter((p) => p.id !== PAGE)
      fx.data.passes.push(LINK.id)
      keepLinkTarget(LINK.id, space.info.id, PAGE)
    })
    await says(tps.editing.lostText)
    expect(button(tsh.copyText)).toBeDefined()
  })

  it('says that it is paused, and what was typed can be copied', async () => {
    await show(() => void (fx.data.guests.refuses = 'full'))
    await says(tgu.page.paused)
    expect(button(tgu.page.edit)).toBeUndefined()
  })

  it('says so when it pauses over what was typed', async () => {
    await show()
    await start()
    fx.data.guests.refuses = 'full'
    await reads()
    await says(tgu.page.paused)
  })

  it('does not ask the question again after it was put away, until they try again', async () => {
    await show()
    await start()
    fx.data.guests = { asks: true, refuses: '', places: [] }
    await add('Hello ')
    await save()
    await says(tgu.page.question.title)
    const asked = sent('/guest').length
    await act(
      async () =>
        void document
          .querySelector('[role="dialog"]')!
          .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    )
    await settle(() => !document.querySelector('[role="dialog"]'), 'the question to go')
    const puts = sent('/draft').length
    await add('More ')
    await save()
    await settle(() => sent('/draft').length > puts, 'the next try')
    await act(async () => void (await new Promise((r) => setTimeout(r, 100))))
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    // The refusal has the question with it: none is asked for besides.
    expect(sent('/guest')).toHaveLength(asked)
  })

  it('is one person’s: the editor of somebody signed in goes with their session', async () => {
    await show(() => void (fx.data.auth.signedIn = fx.data.auth.users[0]!.id))
    await settle(open, 'their editor')
    await add('Private ')
    await act(async () => {
      fx.data.auth.signedIn = null
      m!.qc.setQueryData<SessionInfo>(keys.session, (prev) => prev && { ...prev, user: null })
    })
    await settle(() => !open(), 'the editor to go')
    expect(text()).not.toContain('Private')
    // Nor does whoever is there next hear of it when the page goes.
    space.pages = space.pages.filter((p) => p.id !== PAGE)
    await act(async () => void (await m!.qc.refetchQueries({ queryKey: ['shared', 'state'] })))
    await settle(() => !text().includes('Agenda'), 'the page to go')
    expect(text()).not.toContain(tps.editing.lostText)
  })

  it('has the keyboard in the text once they pressed the button', async () => {
    await show()
    await start()
    await settle(
      () => editor().isFocused || document.activeElement?.classList.contains('ProseMirror') === true,
      'focus',
    )
  })
})
