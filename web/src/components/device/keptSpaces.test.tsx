// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FixtureServer } from '@/api/fixtures/server'
import type { Page } from '@/api/types'
import { draftRef, loadDraft, saveDraft } from '@/editor/draftStore'
import { tk } from '@/i18n/kept'
import { to } from '@/i18n/onboard'
import { t } from '@/i18n'
import { apiErrorText } from '@/i18n/apiErrors'
import { forgetPlaces } from '@/lib/navPlaces'
import { fakeEngine, type FakeEngine } from '@/testing/fakeEngine'
import { click, installDomShims, settle } from '@/testing/harness'
import { settleToasts } from '@/testing/toasts'
import { openApp, type PhoneApp } from '@/testing/phoneApp'

// What an app with an engine shows of the spaces it keeps: the switch of the introduction and of the menu, the notice
// with its list, and the question before somebody signs out.

beforeAll(installDomShims)

let app: PhoneApp | undefined
let engine: FakeEngine | undefined
let space = ''
let id = ''
beforeEach(() => {
  localStorage.clear()
  forgetPlaces()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
})
afterEach(async () => {
  await app?.close()
  engine?.remove()
  app = engine = undefined
  window.history.replaceState(null, '', '/')
})

const $ = (sel: string) => document.querySelector<HTMLElement>(sel)
const button = (words: string) =>
  [...document.querySelectorAll<HTMLElement>('button, [role^="menuitem"]')].find((b) => b.textContent?.trim() === words)
const sets = () => engine!.shell.calls.filter((c) => c.name === 'copies.set').map((c) => c.payload)
const asked = () => localStorage.getItem(`pb.keep-asked.${app!.fx.data.auth.users[0].id}`)

interface Start extends NonNullable<Parameters<typeof fakeEngine>[1]> {
  kept?: boolean
  tour?: boolean
  before?: (fx: FixtureServer) => void
  path?: (space: string) => string
}
async function start({ kept = false, tour = false, readOnly, online, shell, before, path }: Start = {}) {
  app = await openApp((fx) => {
    const { info } = fx.data.spaces.find((s) => s.info.personal) ?? fx.data.spaces[0]
    space = info.id
    id = (fx.on(space)('POST', '/pages', { folder: '', meta: { title: '一页' }, body: '字\n' }).body as Page).id
    if (tour) localStorage.clear()
    engine = fakeEngine(fx, { shell, readOnly, online })
    if (kept) engine.keep(space)
    before?.(fx)
    globalThis.fetch = engine.wire(globalThis.fetch)
    return path?.(space) ?? `/s/${space}/recent`
  })
}

describe('the personal space in the introduction', () => {
  it.each([
    ['ios', 'smartphone'],
    ['desktop', 'monitor'],
  ] as const)('is a step of the tour on %s, on, and is kept once the step is left', async (platform, icon) => {
    await start({ tour: true, shell: { platform } })
    await settle(() => $('[data-slot="tour"]') !== null, 'the tour')
    await settle(() => $('[data-slot="tour-progress"]')!.textContent!.includes('8'), 'the step more', 750)
    await click(button(to.tour.next)!)
    await settle(() => $('[data-slot="keep-switch"]') !== null, 'the switch')
    expect($(`[data-slot="tour"] .lucide-${icon}`)).not.toBeNull()
    expect($('[data-slot="keep-switch"] [role="switch"]')!.getAttribute('aria-checked')).toBe('true')
    expect(sets()).toEqual([])
    await click(button(to.tour.next)!)
    await settle(() => sets().length === 1, 'the call')
    expect(sets()).toEqual([{ space, keep: true }])
    expect(asked()).toBe('1')
  })

  const toSwitch = async () => {
    await start({ tour: true })
    await settle(() => $('[data-slot="tour"]') !== null, 'the tour')
    await settle(() => $('[data-slot="tour-progress"]')!.textContent!.includes('8'), 'the step more', 750)
    await click(button(to.tour.next)!)
    await settle(() => $('[data-slot="keep-switch"]') !== null, 'the switch')
  }

  it('is not kept by who skips the tour on that page, and is not asked again', async () => {
    await toSwitch()
    await click(button(to.tour.skip)!)
    await settle(() => $('[data-slot="tour"]') === null, 'closed', 750)
    expect(asked()).toBe('1')
    expect(sets()).toEqual([])
    await act(async () => void (await new Promise((r) => setTimeout(r, 200))))
    expect($('[data-slot="keep-offer"]')).toBeNull()
  })

  it('is not asked alone of who skipped the tour before that page', async () => {
    await start({ tour: true })
    await settle(() => $('[data-slot="tour"]') !== null, 'the tour')
    await settle(() => $('[data-slot="tour-progress"]')!.textContent!.includes('8'), 'the step more', 750)
    await click(button(to.tour.skip)!)
    await settle(() => $('[data-slot="tour"]') === null, 'closed', 750)
    await act(async () => void (await new Promise((r) => setTimeout(r, 200))))
    expect($('[data-slot="keep-offer"]')).toBeNull()
    expect(asked()).toBe('1')
    expect(sets()).toEqual([])
  })

  it('follows the switch when somebody goes back to that page', async () => {
    await toSwitch()
    // Back says nothing yet, and the page is still there afterwards.
    await click(button(to.tour.back)!)
    expect(asked()).toBeNull()
    await click(button(to.tour.next)!)
    await settle(() => $('[data-slot="keep-switch"]') !== null, 'the switch again')
    await click(button(to.tour.next)!)
    await settle(() => sets().length === 1, 'kept')
    await click(button(to.tour.back)!)
    await settle(() => $('[data-slot="keep-switch"]') !== null, 'the switch a third time')
    await click($('[data-slot="keep-switch"] [role="switch"]')!)
    await click(button(to.tour.next)!)
    await settle(() => sets().length === 2, 'let go')
    expect(sets()).toEqual([
      { space, keep: true },
      { space, keep: false },
    ])
  })

  it('is kept by the button of the question alone, not by closing it', async () => {
    await start()
    await settle(() => $('[data-slot="keep-offer"]') !== null, 'the question', 750)
    await act(async () => {
      $('[data-slot="keep-offer"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    await settle(() => $('[data-slot="keep-offer"]') === null, 'closed', 750)
    expect(sets()).toEqual([])
    expect(asked()).toBe('1')
  })

  it.each([
    ['ios', 'help'],
    ['android', 'help'],
    ['desktop', 'helpComputer'],
  ] as const)('is offered in an app on %s, and says when the first copy waits there', async (platform, words) => {
    await start({ shell: { platform } })
    await settle(() => $('[data-slot="keep-offer"]') !== null, 'the question', 750)
    expect($('[data-slot="keep-switch"]')!.textContent).toContain(tk.offer[words])
    await click(button(tk.offer.done)!)
    await settle(() => sets().length === 1, 'the call')
    expect(sets()).toEqual([{ space, keep: true }])
  })

  it('is not asked any more once it was answered in another window', async () => {
    await start()
    await settle(() => $('[data-slot="keep-offer"]') !== null, 'the question', 750)
    await act(async () => {
      localStorage.setItem(`pb.keep-asked.${app!.fx.data.auth.users[0].id}`, '1')
      window.dispatchEvent(new StorageEvent('storage'))
    })
    await settle(() => $('[data-slot="keep-offer"]') === null, 'closed', 750)
    expect(sets()).toEqual([])
  })

  it('is asked alone where the tour was done elsewhere, and switched off it is never asked again', async () => {
    await start()
    await settle(() => $('[data-slot="keep-offer"]') !== null, 'the question', 750)
    await click($('[data-slot="keep-offer"] [role="switch"]')!)
    await click(button(tk.offer.done)!)
    await settle(() => $('[data-slot="keep-offer"]') === null, 'closed', 750)
    expect(sets()).toEqual([])
    expect(asked()).toBe('1')
    await act(async () => engine!.changed())
    await act(async () => void (await new Promise((r) => setTimeout(r, 200))))
    expect($('[data-slot="keep-offer"]')).toBeNull()
  })

  it.each([
    ['the space is kept', { kept: true }],
    ['the engine does not write', { readOnly: true }],
    [
      'the organization allows no copies',
      { before: (fx: FixtureServer) => void Object.assign(fx.data.features, { 'features.offline': false }) },
    ],
  ])('is not asked where %s', async (_, o) => {
    await start(o)
    await act(async () => void (await new Promise((r) => setTimeout(r, 400))))
    expect($('[data-slot="keep-offer"]')).toBeNull()
    expect(asked()).toBeNull()
  })
})

describe('“Keep on this device” in the menu of a space', () => {
  const menu = async () => {
    const more = () => $(`main button[aria-haspopup="menu"][aria-label^="${t.spaces.current}"]`)
    await settle(() => more() !== null, 'the menu of the space', 750)
    await click(more())
    await settle(() => button(tk.keep) !== undefined, 'the switch', 750)
    return button(tk.keep)!
  }

  it('switches it on, and asks before it lets go of changes that are only here', async () => {
    let refuses = true
    await start({
      path: () => '/me',
      shell: {
        answers: {
          'copies.set': (p: unknown) => {
            const o = p as { keep: boolean; sure?: boolean }
            if (!o.keep && !o.sure && refuses) throw Object.assign(new Error('unsent'), { code: 'unsent' })
            if (o.keep) engine!.keep(space)
            setTimeout(engine!.changed)
          },
        },
      },
      before: (fx) => localStorage.setItem(`pb.keep-asked.${fx.data.auth.users[0].id}`, '1'),
    })
    const item = await menu()
    expect(item.getAttribute('aria-checked')).toBe('false')
    await click(item)
    await settle(() => sets().length === 1, 'the call')
    expect(sets()[0]).toEqual({ space, keep: true })
    await settle(() => button(tk.keep) === undefined, 'closed', 750)
    const again = await menu()
    await settle(() => again.getAttribute('aria-checked') === 'true', 'on')
    await click(again)
    await settle(() => button(tk.remove.cancel) !== undefined, 'the question', 750)
    await click(button(tk.remove.cancel)!)
    expect(sets()).toHaveLength(2)
    refuses = true
    await settle(() => button(tk.remove.cancel) === undefined, 'gone', 750)
    await click(await menu())
    await settle(() => button(tk.remove.confirm) !== undefined, 'the question', 750)
    await click(button(tk.remove.confirm)!)
    await settle(() => sets().length === 4, 'the second word')
    expect(sets().at(-1)).toEqual({ space, keep: false, sure: true })
  })

  it.each([
    ['disk_full', tk.keepFull],
    ['failed', tk.keepFailed],
  ])('says why a space cannot be kept: %s', async (code, words) => {
    await start({
      path: () => '/me',
      shell: { answers: { 'copies.set': () => Promise.reject({ code }) } },
      before: (fx) => localStorage.setItem(`pb.keep-asked.${fx.data.auth.users[0].id}`, '1'),
    })
    await click(await menu())
    const said = () => [...document.querySelectorAll('[data-sonner-toast]')].map((x) => x.textContent)
    await settle(() => said().length === 1, 'the message', 750)
    // For a full device, with the way to what takes its room.
    expect(said()).toEqual([code === 'disk_full' ? words + t.settingsUi.sections.storage : words])
    if (code === 'disk_full') {
      // A press on a message takes hold of the pointer, which jsdom cannot.
      HTMLElement.prototype.setPointerCapture ??= () => {}
      await click(button(t.settingsUi.sections.storage)!)
      await settle(() => $('[data-slot="storage"]') !== null, 'the page', 750)
    }
    await settleToasts()
  })
})

describe('what was not sent, and pages kept twice', () => {
  it('says why, and lists all of it', async () => {
    await start({ kept: true })
    await act(async () =>
      engine!.says(space, {
        items: [
          { page: 'NEW', path: '文/新.md', kind: 'new' },
          { page: id, path: '一页.md', kind: 'changed', held: 'too_large', limit: 1024 * 1024 },
          { path: '旧.md', kind: 'deleted' },
        ],
      }),
    )
    await settle(() => $('[data-slot="device-notice"]') !== null, 'the notice', 750)
    expect($('[data-slot="device-notice"]')!.textContent).toContain('1 MB')
    await click(button(tk.notice.view)!)
    await settle(() => $('[data-slot="device-changes"]') !== null, 'the list')
    const rows = [...document.querySelectorAll('[data-slot="device-changes"] li')]
    expect(rows.map((r) => r.querySelector('p')!.textContent)).toEqual(['一页', '新', '旧'])
    // Each can be looked at, also what was deleted (changeView.test).
    expect(rows.map((r) => r.querySelectorAll('button').length)).toEqual([1, 1, 1])
  })

  it.each([
    [100, 0],
    [300, 2],
  ])('goes on past a hundred for as long as there are more (%i)', async (n, presses) => {
    // (Else it sends them at once.)
    await start({ kept: true, online: () => false })
    await act(async () =>
      engine!.says(space, {
        items: Array.from({ length: n }, (_, i) => ({ page: `P${i}`, path: `题 ${i}.md`, kind: 'changed' })),
        conflicts: [{ kind: 'body', page: id, path: '一页.md', copyPage: 'C' }],
      }),
    )
    await settle(() => button(tk.notice.view) !== undefined, 'the notice', 750)
    await click(button(tk.notice.view)!)
    const rows = () => document.querySelectorAll('[data-slot="device-changes"] ul')[0]?.children.length
    await settle(() => rows() === 100, 'the first rows')
    for (let i = 0; i < presses; i++) {
      const more = button(t.longList.showMore(100))!
      more.focus()
      await click(more)
      expect(rows()).toBe(200 + 100 * i)
      // The button goes with the last step; the keyboard is then at the list, not at the start of the page.
      if (i < presses - 1) expect(document.activeElement).toBe(more)
      else expect(document.activeElement).toBe($('[data-slot="device-changes-list"]'))
    }
    expect(button(t.longList.showMore(100))).toBeUndefined()
  })

  it('fades what scrolls under its title', async () => {
    await start({ kept: true, online: () => false })
    const items = Array.from({ length: 40 }, (_, i) => ({ page: `P${i}`, path: `题 ${i}.md`, kind: 'changed' }))
    const conflicts = [{ kind: 'body', page: id, path: '一页.md', copyPage: 'C' }]
    await act(async () => engine!.says(space, { items, conflicts }))
    await settle(() => button(tk.notice.view) !== undefined, 'the notice', 750)
    await click(button(tk.notice.view)!)
    await settle(() => $('[data-slot="device-changes"] li') !== null, 'the rows')
    const head = $('[data-slot="device-changes"] [data-slot="dialog-header"]')!
    const body = $('[data-slot="device-changes"] [data-slot="dialog-body"]')!
    const scroll = (top: number) => {
      body.scrollTop = top
      body.dispatchEvent(new Event('scroll'))
    }
    expect(head.textContent).toContain(tk.list.help)
    // Its end fades as well, while there is more.
    expect(body.className).toContain('--fade-bottom')
    Object.defineProperties(body, { scrollHeight: { value: 900 }, clientHeight: { value: 300 } })
    scroll(10)
    expect(body.style.getPropertyValue('--fade-bottom')).toBe('24px')
    scroll(600)
    expect(body.style.getPropertyValue('--fade-bottom')).toBe('0px')
    scroll(0)
    expect(head.hasAttribute('data-scrolled')).toBe(false)
    scroll(30)
    expect(head.hasAttribute('data-scrolled')).toBe(true)
    scroll(0)
    expect(head.hasAttribute('data-scrolled')).toBe(false)
  })

  it('says of a change that a newer version of the app wrote that an update opens it', async () => {
    await start({ kept: true, online: () => false })
    await act(async () => engine!.says(space, { items: [{ page: id, kind: 'newer' }] }))
    await settle(() => $('[data-slot="device-notice"]') !== null, 'the notice', 750)
    expect($('[data-slot="device-notice"]')!.textContent).toContain(tk.why.newer)
    await click(button(tk.notice.view)!)
    await settle(() => $('[data-slot="device-changes"] li') !== null, 'the list')
    // Its name and why, and no word for what was done to it.
    expect([...$('[data-slot="device-changes"] li')!.querySelectorAll('p')].map((p) => p.textContent)).toEqual([
      '一页',
      tk.why.newer,
    ])
    expect($('[data-slot="device-changes"]')!.textContent).not.toContain(tk.list.kinds.unreadable)
  })

  it('says nothing of two places or names, of which no second page was kept', async () => {
    await start({ kept: true })
    await act(async () =>
      engine!.says(space, {
        conflicts: [
          { kind: 'path', page: id, path: '一页.md' },
          { kind: 'body', page: id, path: '一页.md', copyPage: 'COPY', copyPath: '一页 (conflict copy).md' },
        ],
      }),
    )
    await settle(() => $('[data-slot="device-notice"]') !== null, 'the notice', 750)
    expect($('[data-slot="device-notice"]')!.textContent).toContain(tk.notice.conflicts(1))
    await click(button(tk.notice.view)!)
    await settle(() => $('[data-slot="device-changes"]') !== null, 'the list')
    expect(document.querySelectorAll('[data-slot="device-changes"] section li')).toHaveLength(1)
    expect(document.querySelectorAll('[data-slot="device-changes"] section a')).toHaveLength(2)
  })

  it('names a page without a title as the lists do, and never by its file', async () => {
    let bare = ''
    await start({
      kept: true,
      // (Else it sends them at once.)
      online: () => false,
      before: (fx) => {
        const made = fx.on(space)('POST', '/pages', { folder: '', meta: {}, body: '买一把剪刀\n' }).body as Page
        bare = made.id
        engine!.keep(space)
      },
    })
    const file = (page: string) => `2026-11-21-${page.slice(-4).toLowerCase()}.md`
    await act(async () =>
      engine!.says(space, {
        items: [
          { page: bare, path: `文/${file(bare)}`, from: file(bare), kind: 'moved' },
          { page: 'UNKNOWN9X4K', path: file('UNKNOWN9X4K'), kind: 'new' },
          { page: 'GONE7Q2M', path: '2026-11-21-2q4k.md', kind: 'changed' },
          { page: id, path: '一页.md', from: '旧名.md', kind: 'moved' },
          { page: 'AWAY', path: '新/书.md', from: '旧/书.md', kind: 'moved' },
        ],
      }),
    )
    await act(async () =>
      engine!.says(space, { conflicts: [{ kind: 'body', page: id, path: '一页.md', copyPage: 'C' }] }),
    )
    await settle(() => button(tk.notice.view) !== undefined, 'the notice', 750)
    await click(button(tk.notice.view)!)
    await settle(() => document.querySelectorAll('[data-slot="device-changes"] ul')[0]?.children.length === 5, 'rows')
    const rows = [...document.querySelectorAll('[data-slot="device-changes"] ul')[0].children].map((r) =>
      [...r.querySelectorAll('p')].map((p) => p.textContent),
    )
    expect(rows).toEqual([
      ['买一把剪刀', tk.list.kinds.movedOnly],
      [t.editor.untitled, tk.list.kinds.new],
      // (Somebody's own title: its end is not the page's.)
      ['2026-11-21-2q4k', tk.list.kinds.changed],
      ['一页', tk.list.kinds.renamed('旧名')],
      ['书', tk.list.kinds.moved('旧')],
    ])
  })

  it('tells of a page kept twice until that is put away', async () => {
    await start({ kept: true })
    const twice = { kind: 'body', page: id, path: '一页.md', copyPage: 'COPY', copyPath: '一页 (conflict copy).md' }
    await act(async () => engine!.says(space, { conflicts: [twice] }))
    await settle(() => $('[data-slot="device-notice"]')?.dataset.kind === 'conflicts', 'the notice', 750)
    await click($(`[aria-label="${tk.notice.dismiss}"]`))
    await settle(
      () =>
        $('[data-slot="device-notice"]')?.closest('[aria-hidden="true"], [inert]') != null ||
        $('[data-slot="device-notice"]') === null,
      'gone',
      750,
    )
    await act(async () => engine!.says(space, { conflicts: [twice, { ...twice, copyPage: 'COPY2' }] }))
    await settle(
      () => $('[data-slot="device-notice"]') !== null && !$('[data-slot="device-notice"]')!.closest('[inert]'),
      'another one',
      750,
    )
  })
})

describe('what the engine says of a whole copy', () => {
  const notice = () => $('[data-slot="device-notice"]')
  const says = (copy: Record<string, unknown>) => act(async () => engine!.says(space, { copy }))
  const there = async (kind: string, words: string) => {
    await settle(() => notice()?.dataset.kind === kind, `the notice of ${kind}`, 750)
    expect(notice()!.textContent).toContain(words)
  }
  const name = () => app!.fx.data.spaces.find((s) => s.info.id === space)!.info.name

  it.each([
    ['server_full', 'error', tk.why.serverFull],
    ['client_too_old', 'error', tk.why.tooOld],
    ['unshared', 'readonly', tk.why.unshared],
    ['no_permission', 'readonly', tk.why.readonly],
    ['another_word', 'readonly', tk.why.readonly],
  ])('says why nothing goes: %s', async (reason, state, words) => {
    await start({ kept: true, online: () => false })
    await says({ state, reason, unsent: 2 })
    await there('held', tk.notice.notSent(name(), words))
  })

  it('says that a space could not be kept, and not that something was not sent', async () => {
    await start({ kept: true })
    await says({ state: 'error', reason: 'names', unsent: 0, held: 1, synced: undefined })
    await there('copy', tk.notice.notKept(name(), tk.why.names))
    expect(button(tk.notice.view)).toBeUndefined()
    await says({ state: 'error', reason: 'disk_full', unsent: 0, held: 0, synced: 1 })
    await settle(() => !!notice()?.textContent?.includes(tk.notice.notCurrent(name(), tk.why.deviceFull)), 'the other')
  })

  it.each(['waiting', 'offline', 'paused', 'failed'])('says nothing of what passes: %s', async (reason) => {
    await start({ kept: true, online: () => false })
    await says({ state: 'unsent', reason, unsent: 1 })
    await act(async () => void (await new Promise((r) => setTimeout(r, 200))))
    expect(notice()).toBeNull()
  })

  const aside = () => engine!.asked.filter((a) => a.path.endsWith('/aside')).map((a) => a.body)
  it('tells of texts beside the space, and tells the engine only when that is put away', async () => {
    await start({ kept: true, shell: { calls: ['copies.export'] } })
    await says({ aside: 3 })
    await there('aside', tk.notice.aside(3, name(), 30))
    expect(aside()).toEqual([])
    await click($(`[aria-label="${tk.notice.dismiss}"]`))
    await settle(() => aside().length === 1, 'the engine was told')
    expect(aside()).toEqual(['{"shown":3}'])
    await settle(() => !notice() || notice()!.closest('[inert], [aria-hidden="true"]') !== null, 'gone', 750)
  })

  it('has them saved by the app, and says that they were seen only once they are', async () => {
    let fails = true
    await start({
      kept: true,
      shell: {
        calls: ['copies.export'],
        answers: {
          'copies.export': () => {
            if (fails) throw Object.assign(new Error('closed'), { code: 'canceled' })
          },
        },
      },
    })
    await says({ aside: 1 })
    await there('aside', tk.notice.aside(1, name(), 30))
    const exports = () => engine!.shell.calls.filter((c) => c.name === 'copies.export').map((c) => c.payload)
    await click(button(tk.signOut.export)!)
    await settle(() => exports().length === 1, 'the first call')
    await there('aside', tk.notice.aside(1, name(), 30))
    expect(aside()).toEqual([])
    fails = false
    await click(button(tk.signOut.export)!)
    await settle(() => !notice() || notice()!.closest('[inert], [aria-hidden="true"]') !== null, 'gone', 750)
    expect(exports()).toEqual([{ space }, { space }])
    expect(aside()).toEqual(['{"shown":1}'])
  })

  it('says nothing of them in an app that cannot save them: they stay until one can', async () => {
    await start({ kept: true })
    await says({ aside: 3 })
    await act(async () => void (await new Promise((r) => setTimeout(r, 200))))
    expect(notice()).toBeNull()
    expect(aside()).toEqual([])
  })

  it('reads the list again when it is opened, also when there are as many as before', async () => {
    await start({ kept: true, online: () => false })
    const held = { kind: 'changed', held: 'refused' }
    await act(async () => engine!.says(space, { items: [{ page: 'A', path: '甲.md', ...held }] }))
    await settle(() => button(tk.notice.view) !== undefined, 'the notice', 750)
    // Another one is held by now.
    await act(async () => engine!.says(space, { items: [{ page: 'B', path: '乙.md', ...held }] }))
    await click(button(tk.notice.view)!)
    await settle(() => $('[data-slot="device-changes"]')?.textContent?.includes('乙') === true, 'the list of now', 750)
  })
})

describe('signing out with changes in a kept space', () => {
  const answer = (which: string) =>
    $(`[data-slot="sign-out-question"] [data-answer="${which}"]`) as HTMLButtonElement | null
  const leaves = () => engine!.shell.calls.filter((c) => c.name === 'account.signOut').map((c) => c.payload)
  const signOut = async (o: Start = {}, items?: Record<string, unknown>[] | (() => Record<string, unknown>[])) => {
    // (Not sent by itself before it is asked.)
    let sends = false
    await start({
      kept: true,
      path: () => '/me',
      online: () => sends,
      ...o,
      shell: { calls: ['account.signOut', 'account.signOut.keep', ...(o.shell?.calls ?? [])], ...o.shell },
    })
    if (items) await act(async () => engine!.says(space, { items: Array.isArray(items) ? items : items() }))
    else
      await act(async () => {
        engine!.device.data.spaces[0].pages.find((p) => p.id === id)!.body = '在设备上写的\n'
        engine!.changed()
      })
    await settle(() => button(t.userMenu.signOut) !== undefined, 'the button', 750)
    await click(button(t.userMenu.signOut)!)
    await settle(() => answer('delete') !== null, 'the question', 750)
    sends = true
  }

  it('sends them first: the server has them, and the app is told that nothing is left', async () => {
    await signOut()
    await click(button(tk.signOut.view)!)
    expect($('[data-slot="unsent-texts"]')!.textContent).toContain('一页')
    // Nothing that cannot be pressed: the question says why they cannot stay.
    expect(answer('keep')).toBeNull()
    expect($('[data-slot="sign-out-question"]')!.textContent).toContain(tk.signOut.cannotStay)
    await click(answer('send'))
    await settle(() => leaves().length === 1, 'signed out', 750)
    expect(leaves()).toEqual([{ keep: false, changes: 'send' }])
    expect(app!.fx.data.spaces.find((s) => s.info.id === space)!.pages.find((p) => p.id === id)!.body).toBe(
      '在设备上写的\n',
    )
  })

  it('deletes them only when that is the answer, and says so to the app', async () => {
    await signOut({}, [{ page: id, path: '一页.md', kind: 'changed', held: 'refused' }])
    expect(answer('send')!.disabled).toBe(true)
    expect(leaves()).toEqual([])
    await click(answer('delete'))
    await settle(() => leaves().length === 1, 'signed out', 750)
    expect(leaves()).toEqual([{ keep: false, changes: 'discard' }])
  })

  it.each([
    ['the number is an old one', 1],
    ['the number says that there is nothing', 0],
  ])('names every change that is there now, when %s', async (_, unsent) => {
    await signOut({}, [{ page: id, path: '一页.md', kind: 'changed' }])
    await click(answer('close'))
    await settle(() => $('[data-slot="sign-out-question"]') === null, 'the question to go', 750)
    const items = [
      { page: id, path: '一页.md', kind: 'changed' },
      { page: 'UNKNOWN9X4K', path: '另一页.md', kind: 'new' },
    ]
    await act(async () => engine!.says(space, { copy: { unsent }, items }))
    await click(button(t.userMenu.signOut)!)
    await settle(() => answer('delete') !== null, 'the question', 750)
    expect($('[data-slot="sign-out-question"]')!.textContent).toContain(tk.signOut.title(2))
  })

  it('names a page without a title that no list has read by the first words the device has', async () => {
    let bare = ''
    const before = (fx: FixtureServer) => {
      bare = (fx.on(space)('POST', '/pages', { folder: '', meta: {}, body: '## 买一把剪刀\n' }).body as Page).id
      engine!.keep(space)
    }
    await signOut({ before }, () => [
      { page: bare, path: `2026-11-21-${bare.slice(-4).toLowerCase()}.md`, kind: 'changed' },
    ])
    await click(button(tk.signOut.view)!)
    expect($('[data-slot="unsent-texts"]')!.textContent).toBe(tk.signOut.change.changed('买一把剪刀'))
  })

  it('names a page without a title as the lists do', async () => {
    await signOut({}, [{ page: 'UNKNOWN9X4K', path: '2026-11-21-9x4k.md', kind: 'new' }])
    await click(button(tk.signOut.view)!)
    expect($('[data-slot="unsent-texts"]')!.textContent).toBe(tk.signOut.change.new(t.editor.untitled))
  })

  it('names every change once they are looked at, also those of pages without a title', async () => {
    const bare: string[] = []
    const before = (fx: FixtureServer) => {
      for (let i = 0; i < 12; i++)
        bare.push((fx.on(space)('POST', '/pages', { folder: '', meta: {}, body: `第 ${i} 件事\n` }).body as Page).id)
      engine!.keep(space)
    }
    await signOut({ before }, () => [
      ...Array.from({ length: 40 }, (_, i) => ({ page: `UNKNOWN${100 + i}`, path: `题 ${i}.md`, kind: 'deleted' })),
      ...bare.map((page) => ({ page, path: `2026-11-21-${page.slice(-4).toLowerCase()}.md`, kind: 'changed' })),
    ])
    const { change } = tk.signOut
    await click(button(tk.signOut.view)!)
    const lines = () => [...document.querySelectorAll('[data-slot="unsent-texts"] li')].map((x) => x.textContent!)
    expect(lines()).toHaveLength(52)
    expect(lines().slice(0, 40)).toEqual(Array.from({ length: 40 }, (_, i) => change.deleted(`题 ${i}`)))
    await settle(() => !lines().includes(change.changed(t.editor.untitled)), 'the names', 750)
    expect(lines().slice(40)).toEqual(bare.map((_, i) => change.changed(`第 ${i} 件事`)))
  })

  it('says that there are others, where the app counts more than it names', async () => {
    await signOut(
      {
        before: () => {
          engine!.keep(space)
          engine!.says(space, { copy: { unsent: 3 } })
        },
      },
      () => [{ page: 'A', path: 'A.md', kind: 'changed' }],
    )
    await click(button(tk.signOut.view)!)
    const lines = [...document.querySelectorAll('[data-slot="unsent-texts"] li')].map((x) => x.textContent)
    const { name } = app!.fx.data.spaces.find((s) => s.info.id === space)!.info
    // Of which space, as there may be several.
    expect(lines).toEqual([tk.signOut.change.changed('A'), tk.signOut.otherChangesIn(name)])
  })

  it('has them saved as files by an app that can', async () => {
    await signOut({ shell: { calls: ['account.signOut', 'account.signOut.keep', 'account.signOut.export'] } })
    await click(answer('export'))
    await settle(() => leaves().length === 1, 'signed out', 750)
    expect(leaves()).toEqual([{ keep: false, changes: 'export' }])
  })

  // A text of another space beside the changes of the kept one.
  const withDraft = (calls: string[]) => {
    let ref = ''
    const before = (fx: FixtureServer) => {
      ref = draftRef(fx.data.auth.users[0].id, 'ANOTHERSPACE', '01JD3K8Q7Z')
      saveDraft(ref, {
        baseRev: '1',
        fields: { title: '别处', subtitle: '', source: [], tags: [] },
        bodyText: '别处写的\n',
        savedAt: Date.now(),
        token: 'one',
        mark: 'aaaaaaaa-5',
      })
    }
    return signOut({ before, shell: { calls } }).then(() => ref)
  }

  it('has them saved as files also beside a text that can stay, and that one stays', async () => {
    const ref = await withDraft(['account.signOut', 'account.signOut.keep', 'account.signOut.export'])
    expect($('[data-slot="sign-out-question"]')!.textContent).toContain(tk.signOut.cannotStay)
    expect($('[data-slot="sign-out-question"]')!.textContent).toContain(tk.signOut.othersStay)
    expect(answer('keep')).toBeNull()
    await click(answer('export'))
    await settle(() => leaves().length === 1, 'signed out', 750)
    expect(leaves()).toEqual([{ keep: true, changes: 'export' }])
    expect(loadDraft(ref)).not.toBeNull()
  })

  it('is not offered as files by an app that would take the other text away', async () => {
    await withDraft(['account.signOut', 'account.signOut.export'])
    expect(answer('export')).toBeNull()
  })
})

describe('a sign-out that waits for the network', () => {
  const answer = (which: string) =>
    $(`[data-slot="sign-out-question"] [data-answer="${which}"]`) as HTMLButtonElement | null
  const called = (name: string) => engine!.shell.calls.filter((c) => c.name === name)
  const ask = async (more: string[], answers: Record<string, unknown>) => {
    let sends = false
    await start({
      kept: true,
      path: () => '/me',
      online: () => sends,
      shell: { calls: ['account.signOut', 'account.signOut.keep', ...more], answers },
    })
    await act(async () => {
      engine!.device.data.spaces[0].pages.find((p) => p.id === id)!.body = '在设备上写的\n'
      engine!.changed()
    })
    await settle(() => button(t.userMenu.signOut) !== undefined, 'the button', 750)
    await click(button(t.userMenu.signOut)!)
    await settle(() => answer('send') !== null, 'the question', 750)
    sends = true
  }

  it('is ended by the person while the app sends, and nobody is signed out', async () => {
    let end: (why: unknown) => void = () => undefined
    await ask(['account.signOut.cancel'], {
      'account.signOut': () => new Promise((_, no) => (end = no)),
      'account.signOut.cancel': () => end({ code: 'canceled' }),
    })
    await click(answer('send'))
    await settle(() => called('account.signOut').length === 1, 'the app signs out', 750)
    expect(answer('stop')!.disabled).toBe(false)
    await click(answer('stop'))
    await settle(() => $('[data-slot="sign-out-question"]') === null, 'the question to go', 750)
    expect(called('account.signOut.cancel')).toHaveLength(1)
    expect(window.location.pathname).not.toBe('/login')
    expect(button(t.userMenu.signOut)).toBeDefined()
  })

  it.each(['delete', 'send'])('is ended before the app is asked, after "%s": it never is', async (choice) => {
    await ask(['account.signOut.cancel'], {})
    let kept: () => void = () => undefined
    // (Every start has modules of its own.)
    const { syncedPrefs } = await import('@/lib/syncedPrefs')
    const prefs = vi.spyOn(syncedPrefs()!, 'flush').mockReturnValue(new Promise((done) => (kept = done)))
    await click(answer(choice))
    await settle(
      () => answer('stop')?.disabled === false && prefs.mock.calls.length > 0,
      'the settings on their way',
      750,
    )
    await click(answer('stop'))
    await settle(() => $('[data-slot="sign-out-question"]') === null, 'the question to go', 750)
    await act(async () => kept())
    prefs.mockRestore()
    expect(called('account.signOut')).toHaveLength(0)
    expect(window.location.pathname).not.toBe('/login')
    expect(button(t.userMenu.signOut)).toBeDefined()
  })

  it('is ended, and what the app says then is not asked about again', async () => {
    let end: (why: unknown) => void = () => undefined
    await ask(['account.signOut.cancel'], {
      'account.signOut': () => new Promise((_, no) => (end = no)),
      'account.signOut.cancel': () => end({ code: 'unsent' }),
    })
    await click(answer('send'))
    await settle(() => called('account.signOut').length === 1, 'the app signs out', 750)
    await click(answer('stop'))
    await settle(() => $('[data-slot="sign-out-question"]') === null, 'the question to go', 750)
    expect(called('account.signOut')).toHaveLength(1)
    expect(window.location.pathname).not.toBe('/login')
  })

  it('has no such button in an app that cannot end it', async () => {
    await ask([], { 'account.signOut': () => new Promise(() => undefined) })
    await click(answer('send'))
    await settle(() => called('account.signOut').length === 1, 'the app signs out', 750)
    expect(answer('stop')!.disabled).toBe(true)
  })

  it('is ended while the engine sends a space, and asks again', async () => {
    await ask([], {})
    const real = globalThis.fetch
    let sent = 0
    let off = false
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
      String(input).endsWith('/settle')
        ? new Promise((_, no) => {
            sent++
            init!.signal!.addEventListener('abort', () => {
              off = true
              no(new DOMException('', 'AbortError'))
            })
          })
        : real(input, init)) as typeof fetch
    await click(answer('send'))
    await settle(() => answer('stop') !== null && sent > 0, 'the sending', 750)
    await click(answer('stop'))
    await settle(() => answer('send') !== null, 'the question again', 750)
    expect(off).toBe(true)
    expect(called('account.signOut')).toHaveLength(0)
  })
})

describe('signing out when the app cannot', () => {
  // (Those of the test before are not this one's.)
  afterEach(settleToasts)
  const answer = (which: string) =>
    $(`[data-slot="sign-out-question"] [data-answer="${which}"]`) as HTMLButtonElement | null
  const leaves = () => engine!.shell.calls.filter((c) => c.name === 'account.signOut').map((c) => c.payload)
  const title = () => $('[data-slot="sign-out-question"] [data-slot="alert-dialog-title"]')?.textContent
  const signOut = async (does: (changes: string) => void, more: string[] = []) => {
    await start({
      kept: true,
      path: () => '/me',
      online: () => false,
      shell: {
        calls: ['account.signOut', 'account.signOut.keep', ...more],
        answers: { 'account.signOut': (p: unknown) => does((p as { changes: string }).changes) },
      },
    })
    await settle(() => button(t.userMenu.signOut) !== undefined, 'the button', 750)
    await click(button(t.userMenu.signOut)!)
  }
  const refuse = (code: string) => {
    throw Object.assign(new Error(), { code })
  }
  const gone = () => settle(() => $('[data-slot="sign-out-question"]') === null, 'the question to go', 750)
  const said = () => [...document.querySelectorAll('[data-sonner-toast]')].map((x) => x.textContent)

  it('offers to delete what is on this device, and deletes nothing by itself', async () => {
    await signOut((changes) => void (changes !== 'discard' && refuse('failed')))
    await settle(() => title() === tk.signOut.broken.title, 'the question', 750)
    expect($('[data-slot="sign-out-question"]')!.textContent).toContain(tk.signOut.broken.help)
    expect(leaves()).toEqual([{ keep: false, changes: 'send' }])
    await settle(() => document.activeElement === answer('keep'), 'the focus on staying')
    await click(answer('keep'))
    await gone()
    expect(leaves()).toHaveLength(1)
    expect(said()).toEqual([])
    expect(button(t.userMenu.signOut)).toBeDefined()

    await click(button(t.userMenu.signOut)!)
    await settle(() => title() === tk.signOut.broken.title, 'the question', 750)
    await click(answer('delete'))
    await settle(() => window.location.pathname === '/login', 'signed out', 750)
    expect(leaves().at(-1)).toEqual({ keep: false, changes: 'discard' })
  })

  it('deletes the texts that were to stay, when deleting is the way out', async () => {
    await start({
      path: () => '/me',
      shell: {
        calls: ['account.signOut', 'account.signOut.keep'],
        answers: {
          'account.signOut': (p: unknown) =>
            (p as { changes?: string }).changes !== 'discard' ? refuse('failed') : undefined,
        },
      },
      // (One is of a version that this one does not read.)
      before: (fx) => {
        const me = fx.data.auth.users[0].id
        const text = { baseRev: 'x', fields: { title: '甲', subtitle: '', source: [], tags: [] }, savedAt: 1 }
        saveDraft(draftRef(me, space, id), { ...text, bodyText: '没有发送的\n', token: 'one', mark: 'aaaaaaaa-5' })
        localStorage.setItem(`pb.draft.${me}/${space}/other`, JSON.stringify({ v: 99, title: '新格式' }))
        localStorage.setItem(`pb.template-draft.${me}/${space}/周报`, '{}')
        // Another person's stays, whatever this one says.
        localStorage.setItem(`pb.template-draft.someone/${space}/周报`, '{}')
      },
    })
    const texts = () => Object.keys(localStorage).filter((k) => /^pb\.(draft|template-draft)\./.test(k))
    await act(async () => app!.fx.data.auth.users)
    await settle(() => button(t.userMenu.signOut) !== undefined, 'the button', 750)
    expect(texts()).toHaveLength(4)
    await click(button(t.userMenu.signOut)!)
    await settle(() => answer('keep') !== null, 'the question', 750)
    await click(answer('keep'))
    await settle(() => title() === tk.signOut.broken.title, 'the second question', 750)
    expect(texts()).toHaveLength(4)
    await click(answer('delete'))
    await settle(() => window.location.pathname === '/login', 'signed out', 750)
    expect(texts()).toEqual([`pb.template-draft.someone/${space}/周报`])
    // (That one is why the app keeps the storage of the window.)
    expect(leaves()).toEqual([
      { keep: true, changes: 'send' },
      { keep: true, changes: 'discard' },
    ])
  })

  it('says so, and stays, when deleting fails too', async () => {
    await signOut(() => refuse('failed'))
    await settle(() => title() === tk.signOut.broken.title, 'the question', 750)
    await click(answer('delete'))
    await settle(() => said().length === 1, 'the message', 750)
    await gone()
    expect(leaves()).toHaveLength(2)
    expect(window.location.pathname).not.toBe('/login')
  })

  it('asks again, without a message, when the save window was closed', async () => {
    let cancels = true
    await signOut(
      (changes) => {
        if (changes === 'send') refuse('unsent')
        if (cancels) refuse('canceled')
      },
      ['account.signOut.export'],
    )
    await settle(() => answer('export') !== null, 'the question', 750)
    await click(answer('export'))
    await settle(() => leaves().length === 2 && answer('export') !== null, 'the question again', 750)
    expect(said()).toEqual([])
    expect(window.location.pathname).not.toBe('/login')
    cancels = false
    await click(answer('export'))
    await settle(() => window.location.pathname === '/login', 'signed out', 750)
    expect(leaves().at(-1)).toEqual({ keep: false, changes: 'export' })
  })

  it('says nothing of a cancellation without a question', async () => {
    await signOut(() => refuse('canceled'))
    await settle(() => leaves().length === 1, 'the call', 750)
    await act(async () => void (await new Promise((r) => setTimeout(r, 300))))
    expect(said()).toEqual([])
    expect($('[data-slot="sign-out-question"]')).toBeNull()
    expect(window.location.pathname).not.toBe('/login')
  })
})

describe('a connection that is found gone by the first list of a space', () => {
  it('shows that list from the device', async () => {
    let gone = false
    await start({ kept: true, path: () => '/me', online: () => !gone })
    const list = () => engine!.asked.some((a) => a.path.startsWith(`/spaces/${space}/pages`))
    await settle(() => $('[data-nav="home"]') !== null, 'the bar', 750)
    const through = globalThis.fetch
    globalThis.fetch = (async (input, init) => {
      if (gone && !String(input).startsWith('/device/')) throw new TypeError('Failed to fetch')
      return through(input, init)
    }) as typeof fetch
    // Nothing has been read of the space, and nobody knows yet.
    gone = true
    await click($('[data-nav="home"]')!)
    await settle(list, 'the list is asked of the device', 750)
    await settle(() => document.body.textContent!.includes('一页'), 'the list', 750)
  }, 40_000)
})

describe('signing out with texts that no list has', () => {
  const answer = (which: string) =>
    $(`[data-slot="sign-out-question"] [data-answer="${which}"]`) as HTMLButtonElement | null
  const leaves = () => engine!.shell.calls.filter((c) => c.name === 'account.signOut').map((c) => c.payload)
  const calls = ['account.signOut', 'account.signOut.keep', 'account.signOut.export']
  const press = async () => {
    await settle(() => button(t.userMenu.signOut) !== undefined, 'the button', 750)
    await click(button(t.userMenu.signOut)!)
  }

  it('asks about those kept beside a space, which nothing sends', async () => {
    await start({ kept: true, path: () => '/me', shell: { calls } })
    await act(async () => engine!.says(space, { copy: { aside: 2 } }))
    await press()
    await settle(() => answer('delete') !== null, 'the question', 750)
    const { name } = app!.fx.data.spaces.find((s) => s.info.id === space)!.info
    await click(button(tk.signOut.view)!)
    expect($('[data-slot="unsent-texts"]')!.textContent).toBe(tk.signOut.aside(2, name))
    expect(answer('send')!.disabled).toBe(true)
    await click(answer('export'))
    await settle(() => leaves().length === 1, 'signed out', 750)
    expect(leaves()).toEqual([{ keep: false, changes: 'export' }])
  })

  it('asks when the app says that there is something the page does not know of', async () => {
    await start({
      kept: true,
      path: () => '/me',
      shell: {
        calls,
        answers: {
          'account.signOut': (p: unknown) => {
            if ((p as { changes?: string }).changes === 'send') throw Object.assign(new Error(), { code: 'unsent' })
          },
        },
      },
    })
    await press()
    await settle(() => answer('delete') !== null, 'the question', 750)
    await click(button(tk.signOut.view)!)
    expect($('[data-slot="unsent-texts"]')!.textContent).toBe(tk.signOut.others)
    expect(leaves()).toEqual([{ keep: false, changes: 'send' }])
    await click(answer('delete'))
    await settle(() => leaves().length === 2, 'signed out', 750)
    expect(leaves()[1]).toEqual({ keep: false, changes: 'discard' })
  })
})

describe('a start with changes of an earlier one', () => {
  it('reads the space from the device until the server has them, with a connection too', async () => {
    await start({
      kept: true,
      path: (s) => `/s/${s}/p/${id}`,
      before: () => void (engine!.device.data.spaces[0].pages.find((p) => p.id === id)!.body = '昨天写的\n'),
    })
    const words = () => $('.tiptap.pb-prose')?.textContent
    await settle(() => words() !== undefined, 'the page', 750)
    expect(words()).toBe('昨天写的')
    const stored = () => app!.fx.data.spaces.find((s) => s.info.id === space)!.pages.find((p) => p.id === id)!.body
    await settle(() => stored() === '昨天写的\n', 'the server has it', 1500)
    expect(words()).toBe('昨天写的')
  }, 40_000)
})

describe('“Keep on this device” in the space menu', () => {
  it('is a row that is switched where it stands, and closes only for a question', async () => {
    let refuses = true
    await start({
      path: () => `/s/${space}/`,
      shell: {
        answers: {
          'copies.set': (p: unknown) => {
            const o = p as { keep: boolean; sure?: boolean }
            if (!o.keep && !o.sure && refuses) throw Object.assign(new Error('unsent'), { code: 'unsent' })
            if (o.keep) engine!.keep(space)
            refuses = false
            setTimeout(engine!.changed)
          },
        },
      },
      before: (fx) => localStorage.setItem(`pb.keep-asked.${fx.data.auth.users[0].id}`, '1'),
    })
    const trigger = () => $('[data-slot="space-capsule"], [data-slot="switcher"]')
    await settle(() => trigger() !== null, 'the switcher', 750)
    await click(trigger()!)
    const row = () => $('[data-menu="space"] [role="menuitemcheckbox"]')
    await settle(() => row() !== null, 'the row', 750)
    expect(row()!.getAttribute('aria-checked')).toBe('false')
    await click(row()!)
    await settle(() => row()?.getAttribute('aria-checked') === 'true', 'on, in the menu that stayed', 750)
    expect($('[data-slot="space-head"]')!.textContent).toContain(t.spaces.keptNote)
    refuses = true
    await click(row()!)
    await settle(() => button(tk.remove.cancel) !== undefined, 'the question', 750)
    await settle(() => row() === null, 'the menu gone', 750)
    await click(button(tk.remove.cancel)!)
    expect(sets()).toHaveLength(2)
  })
})

describe('what is deleted is what was shown', () => {
  afterEach(settleToasts)
  const question = () => $('[data-slot="sign-out-question"]')
  const answer = (which: string) =>
    $(`[data-slot="sign-out-question"] [data-answer="${which}"]`) as HTMLButtonElement | null
  const title = () => $('[data-slot="sign-out-question"] [data-slot="alert-dialog-title"]')?.textContent
  const leaves = () => engine!.shell.calls.filter((c) => c.name === 'account.signOut').map((c) => c.payload)
  const calls = ['account.signOut', 'account.signOut.keep']
  const refuse = (code: string) => {
    throw Object.assign(new Error(), { code })
  }
  const changed = (page: string) => ({ page, path: `${page}.md`, kind: 'changed' })
  const seen = (...items: object[]) => ({ seen: `seen:${JSON.stringify(items)}` })
  // `does`: what the app says to the nth sign-out.
  const begin = async (says: Parameters<FakeEngine['says']>[1], does: (n: number) => void, more: string[] = []) => {
    await start({
      kept: true,
      path: () => '/me',
      online: () => false,
      shell: { calls: [...calls, ...more], answers: { 'account.signOut': () => does(leaves().length) } },
    })
    await act(async () => engine!.says(space, says))
    await settle(() => button(t.userMenu.signOut) !== undefined, 'the button', 750)
    await click(button(t.userMenu.signOut)!)
    await settle(() => answer('delete') !== null, 'the question', 750)
  }

  it('is asked about with the newest list each time the app refuses', async () => {
    const lists = [[changed('A')], [changed('A'), changed('B')], [changed('A'), changed('B'), changed('C')]]
    await begin({ items: lists[0] }, (n) => {
      if (n > 3) return
      // Something was written while the app looked; the last time it only says no.
      if (lists[n]) engine!.says(space, { items: lists[n] })
      refuse('unsent')
    })
    expect(title()).toBe(tk.signOut.title(1))
    expect(question()!.textContent).not.toContain(tk.signOut.changed)
    for (const n of [1, 2, 3]) {
      await click(answer('delete'))
      await settle(() => leaves().length === n && answer('delete') !== null, 'the question again', 750)
      expect(engine!.agreed.get(space)).toEqual(seen(...lists[n - 1]))
      expect(title()).toBe(tk.signOut.title(Math.min(n + 1, 3)))
      // (The last time it is the same list.)
      expect(question()!.textContent!.includes(tk.signOut.changed)).toBe(n < 3)
      expect(window.location.pathname).not.toBe('/login')
    }
    await click(answer('delete'))
    await settle(() => window.location.pathname === '/login', 'signed out', 750)
    expect(leaves()).toEqual(Array(4).fill({ keep: false, changes: 'discard' }))
  })

  it('is asked about again when the list is another one by the time of the answer', async () => {
    await begin({ items: [changed('A')] }, () => undefined)
    await act(async () => engine!.says(space, { items: [changed('B')] }))
    await click(answer('delete'))
    await settle(() => question()?.textContent?.includes(tk.signOut.changed) === true, 'the question again', 750)
    expect(leaves()).toEqual([])
    expect(engine!.agreed.size).toBe(0)
  })

  it('names the spaces that could not be looked at, and says so to the engine', async () => {
    await begin({ unread: true }, () => undefined)
    const { name } = app!.fx.data.spaces.find((s) => s.info.id === space)!.info
    expect(title()).toBe(tk.signOut.unchecked.title)
    expect(question()!.textContent).toContain(tk.signOut.unchecked.help)
    expect($('[data-slot="sign-out-unchecked"]')!.textContent).toBe(name)
    expect(answer('send')).toBeNull()
    await click(answer('delete'))
    await settle(() => leaves().length === 1, 'signed out', 750)
    expect(engine!.agreed.get(space)).toEqual({ unknown: true })
    expect(leaves()).toEqual([{ keep: false, changes: 'discard' }])
  })

  it('counts them beside the changes that are known', async () => {
    let other = ''
    await start({
      kept: true,
      path: () => '/me',
      online: () => false,
      shell: { calls },
      before: (fx) => {
        const second = structuredClone(fx.data.spaces[0])
        other = second.info.id = 'SECOND0001'
        second.info.name = '另一个空间'
        fx.data.spaces.push(second)
        engine!.keep(other)
      },
    })
    await act(async () => {
      engine!.says(space, { items: [changed('A')] })
      engine!.says(other, { unread: true })
    })
    await settle(() => button(t.userMenu.signOut) !== undefined, 'the button', 750)
    await click(button(t.userMenu.signOut)!)
    await settle(() => answer('delete') !== null, 'the question', 750)
    expect(title()).toBe(tk.signOut.title(1))
    expect($('[data-slot="sign-out-unchecked"]')).toBeNull()
    await click(button(tk.signOut.unchecked.more(1))!)
    expect($('[data-slot="sign-out-unchecked"]')).not.toBeNull()
    await click(answer('delete'))
    await settle(() => leaves().length === 1, 'signed out', 750)
    expect(engine!.agreed.get(space)).toEqual(seen(changed('A')))
    expect(engine!.agreed.get(other)).toEqual({ unknown: true })
  })

  it('agrees to no space that was not shown, and shows it once the app refuses', async () => {
    let second = ''
    await start({
      kept: true,
      path: () => '/me',
      online: () => false,
      shell: { calls, answers: { 'account.signOut': () => void (leaves().length < 2 && refuse('unsent')) } },
      before: (fx) => {
        const other = structuredClone(fx.data.spaces[0])
        second = other.info.id = 'SECOND0001'
        other.info.name = '另一个空间'
        fx.data.spaces.push(other)
        engine!.keep(second)
      },
    })
    await act(async () => {
      engine!.says(space, { items: [changed('A')] })
      // Its first copy is not whole: it has no list, and no number.
      engine!.says(second, { unread: true, copy: { state: 'making', synced: undefined } })
    })
    await settle(() => button(t.userMenu.signOut) !== undefined, 'the button', 750)
    await click(button(t.userMenu.signOut)!)
    await settle(() => answer('delete') !== null, 'the question', 750)
    expect(question()!.textContent).not.toContain(tk.signOut.unchecked.more(1))
    await click(answer('delete'))
    await settle(() => question()?.textContent?.includes(tk.signOut.unchecked.more(1)) === true, 'the space', 750)
    expect([...engine!.agreed.keys()]).toEqual([space])
    await click(answer('delete'))
    await settle(() => leaves().length === 2, 'signed out', 750)
    expect(engine!.agreed.get(second)).toEqual({ unknown: true })
  })

  it('names a space that would be lost without a change in it', async () => {
    await begin({ seen: 'the last copy' }, () => undefined)
    const { name } = app!.fx.data.spaces.find((s) => s.info.id === space)!.info
    await click(button(tk.signOut.view)!)
    expect($('[data-slot="unsent-texts"]')!.textContent).toBe(name)
    await click(answer('delete'))
    await settle(() => leaves().length === 1, 'signed out', 750)
    expect(engine!.agreed.get(space)).toEqual({ seen: 'the last copy' })
  })

  it.each([
    ['gone', tk.signOut.allGone],
    ['unshared', tk.signOut.allUnshared],
  ] as const)('says before its changes that all of a space goes, which is %s', async (gone, words) => {
    await begin({ items: ['A', 'B', 'C', 'D'].map(changed), gone, beside: 2 }, () => undefined)
    const { name } = app!.fx.data.spaces.find((s) => s.info.id === space)!.info
    await click(button(tk.signOut.view)!)
    expect($('[data-slot="unsent-texts"] li')!.textContent).toBe(words(name))
  })

  it('names every space that goes as a whole, also after a round of sending', async () => {
    const n = 5
    await start({
      kept: true,
      path: () => '/me',
      online: () => false,
      shell: { calls },
      before: (fx) => {
        for (let i = 0; i < n; i++) {
          const other = structuredClone(fx.data.spaces[0])
          other.info.id = `GONE00000${i}`
          other.info.name = `空间${i}`
          fx.data.spaces.push(other)
          engine!.keep(other.info.id)
        }
      },
    })
    await act(async () => {
      for (let i = 0; i < n; i++) engine!.says(`GONE00000${i}`, { gone: 'gone', seen: `all of ${i}` })
      engine!.says(space, { items: ['A', 'B', 'C', 'D'].map(changed) })
    })
    await settle(() => button(t.userMenu.signOut) !== undefined, 'the button', 750)
    await click(button(t.userMenu.signOut)!)
    await settle(() => answer('delete') !== null, 'the question', 750)
    await click(button(tk.signOut.view)!)
    const lines = () => [...document.querySelectorAll('[data-slot="unsent-texts"] li')].map((x) => x.textContent!)
    const whole = () => lines().filter((x) => /空间\d/.test(x))
    const check = () => {
      expect(whole()).toHaveLength(n)
      expect(
        lines()
          .slice(0, n)
          .map((x) => /空间\d/.exec(x)?.[0]),
      ).toEqual([0, 1, 2, 3, 4].map((i) => `空间${i}`))
    }
    check()
    expect(lines()).toHaveLength(n + 4)
    await click(answer('send'))
    await settle(() => title() === t.unsent.signOut.leftTitle(n + 4), 'the question after sending', 1500)
    check()
    expect(lines()).toHaveLength(n + 3)
    await click(button(t.unsent.signOut.all(n + 4))!)
    expect(lines()).toHaveLength(n + 4)
  })

  it('counts all that is kept beside a space, also what was told of', async () => {
    await begin({ beside: 2, seen: 'x' }, () => undefined)
    const { name } = app!.fx.data.spaces.find((s) => s.info.id === space)!.info
    await click(button(tk.signOut.view)!)
    expect($('[data-slot="unsent-texts"]')!.textContent).toBe(tk.signOut.aside(2, name))
  })

  it('ends with a message when the last question does not help either', async () => {
    await begin({ items: [changed('A')] }, () => refuse('unsent'), ['account.signOut.everything'])
    engine!.dead = true
    await click(answer('delete'))
    await settle(() => question()?.textContent?.includes(tk.signOut.changed) === true, 'the question again', 750)
    await click(answer('delete'))
    await settle(() => title() === tk.signOut.broken.title, 'the last question', 750)
    await click(answer('delete'))
    await settle(() => question() === null, 'the question to go', 750)
    expect(document.querySelector('[data-sonner-toast]')!.textContent).toBe(tk.signOut.unsent)
    expect(window.location.pathname).not.toBe('/login')
    expect(leaves()).toHaveLength(2)
  })

  it('asks about what is of no space in the list', async () => {
    await start({ kept: true, path: () => '/me', online: () => false, shell: { calls } })
    engine!.rest = { files: 2, seen: 'rest-1' }
    await settle(() => button(t.userMenu.signOut) !== undefined, 'the button', 750)
    await click(button(t.userMenu.signOut)!)
    await settle(() => answer('delete') !== null, 'the question', 750)
    await click(button(tk.signOut.view)!)
    expect($('[data-slot="unsent-texts"]')!.textContent).toBe(tk.signOut.others)
    await click(answer('delete'))
    await settle(() => leaves().length === 1, 'signed out', 750)
    expect(engine!.agreed.get('')).toEqual({ seen: 'rest-1' })
  })

  it.each([
    ['an app that knows it', ['account.signOut.everything'], { everything: true }],
    ['another app', [], {}],
  ])('is everything only after the question that says so, in %s', async (_, more, told) => {
    await begin({ items: [changed('A')] }, (n) => void (n < 2 && refuse('unsent')), more)
    engine!.dead = true
    await click(answer('delete'))
    // The list is another one: it cannot be read any more.
    await settle(() => question()?.textContent?.includes(tk.signOut.changed) === true, 'the question again', 750)
    await click(answer('delete'))
    await settle(() => title() === tk.signOut.broken.title, 'the last question', 750)
    expect(leaves()).toEqual([{ keep: false, changes: 'discard' }])
    await click(answer('delete'))
    await settle(() => window.location.pathname === '/login', 'signed out', 750)
    expect(leaves()[1]).toEqual({ keep: false, changes: 'discard', ...told })
  })

  describe('and can be looked at before a space is removed from the device', () => {
    // (A notice on the page may offer the same.)
    const view = () => $('[data-question] button[aria-expanded]')
    const lines = () => [...document.querySelectorAll('[data-slot="unsent-texts"] li')].map((x) => x.textContent!)
    const words = () => $('[data-question] [data-slot="alert-dialog-description"]')?.textContent
    async function remove(what: Parameters<FakeEngine['says']>[1], before?: (fx: FixtureServer) => void) {
      let refusals = 0
      await start({
        kept: true,
        path: () => `/s/${space}/`,
        online: () => false,
        shell: { answers: { 'copies.set': () => void (refusals++ < 3 && refuse('unsent')) } },
        before,
      })
      await act(async () => engine!.says(space, what))
      const trigger = () => $('[data-slot="space-capsule"], [data-slot="switcher"]')
      await settle(() => trigger() !== null, 'the switcher', 750)
      await click(trigger()!)
      const row = () => $('[data-menu="space"] [role="menuitemcheckbox"]')
      await settle(() => row()?.getAttribute('aria-checked') === 'true', 'the row', 750)
      await click(row()!)
      await settle(() => words() !== undefined, 'the question', 750)
    }

    it.each([1, 4, 300])('all of them at once (%i)', async (n) => {
      await remove({ items: Array.from({ length: n }, (_, i) => ({ page: `P${i}`, path: `题 ${i}.md`, kind: 'new' })) })
      expect(words()).toBe(tk.remove.text)
      expect(lines()).toHaveLength(0)
      expect(view()!.getAttribute('aria-expanded')).toBe('false')
      await settle(() => document.activeElement === button(tk.remove.cancel), 'the focus')
      await click(view()!)
      expect(lines()).toEqual(Array.from({ length: n }, (_, i) => tk.signOut.change.new(`题 ${i}`)))
      expect($('[data-slot="unsent-texts"]')!.getAttribute('aria-label')).toBe(tk.list.title)
      expect($('[data-slot="unsent-texts"]')!.tabIndex).toBe(n > 1 ? 0 : -1)
    })

    it('with the words of pages without a title, and what is kept beside the space', async () => {
      const bare: string[] = []
      const before = (fx: FixtureServer) => {
        for (let i = 0; i < 12; i++)
          bare.push((fx.on(space)('POST', '/pages', { folder: '', meta: {}, body: `第 ${i} 件事\n` }).body as Page).id)
        engine!.keep(space)
        engine!.says(space, {
          items: bare.map((page) => ({ page, path: `2026-11-21-${page.slice(-4).toLowerCase()}.md`, kind: 'changed' })),
          beside: 2,
        })
      }
      await remove({}, before)
      await click(view()!)
      const { change, aside } = tk.signOut
      await settle(() => !lines().includes(change.changed(t.editor.untitled)), 'the names', 750)
      const { name } = app!.fx.data.spaces.find((s) => s.info.id === space)!.info
      const all = [aside(2, name), ...bare.map((_, i) => change.changed(`第 ${i} 件事`))]
      expect(lines()).toEqual(all)
      // Opened again, it has them at once.
      const looks = () => engine!.asked.filter((x) => /\/pages\/[^/?]+$/.test(x.path)).length
      const asked = looks()
      await click(view()!)
      await settle(() => lines().length === 0, 'folded', 750)
      await click(view()!)
      expect(lines()).toEqual(all)
      expect(looks()).toBe(asked)
    })

    it('and says that there are others, where the app counts more than it names', async () => {
      await remove({ items: [changed('A')], copy: { unsent: 3 } })
      await click(view()!)
      expect(lines()).toEqual([tk.signOut.change.changed('A'), tk.signOut.otherChanges])
    })

    it('and does not say what was done, where only that it is there is known', async () => {
      const { change } = tk.signOut
      await remove({ items: ['newer', 'unreadable', 'draft'].map((kind) => ({ kind, path: `${kind}.md` })) })
      await click(view()!)
      expect(lines()).toEqual([change.newer('newer'), change.unreadable('unreadable'), change.changed('draft')])
    })

    it('as they are when it is asked again', async () => {
      await remove({ items: [changed('A')] })
      await click(view()!)
      expect(lines()).toHaveLength(1)
      await act(async () => engine!.says(space, { items: [changed('A'), changed('B')] }))
      // What the answer deletes is what was shown: the list stays as it was until it is asked again.
      const { deviceCopies } = await import('@/lib/deviceCopies')
      await settle(() => deviceCopies.get().changes.get(space)?.items.length === 2, 'the news', 750)
      expect(lines()).toHaveLength(1)
      await click(button(tk.remove.confirm)!)
      await settle(() => words() === tk.remove.changed(tk.remove.text), 'the question again', 750)
      expect(engine!.agreed.get(space)).toEqual(seen(changed('A')))
      if (view()!.getAttribute('aria-expanded') === 'false') await click(view()!)
      expect(lines()).toHaveLength(2)
    })

    it('with the words of now where the same page was changed again', async () => {
      await remove({ items: [changed('A')] })
      await click(view()!)
      const again = async (what: Parameters<FakeEngine['says']>[1]) => {
        await act(async () => engine!.says(space, what))
        await click(button(tk.remove.confirm)!)
        await settle(() => words() === tk.remove.changed(tk.remove.text), 'the question again', 750)
        if (view()!.getAttribute('aria-expanded') === 'false') await click(view()!)
      }
      // (No list has read this page: its words are the device's.)
      const page = engine!.device.on(space)('POST', '/pages', { folder: '', meta: {}, body: '买一把剪刀\n' })
        .body as Page
      const path = `2026-11-21-${page.id.slice(-4).toLowerCase()}.md`
      await again({ items: [{ page: page.id, path, kind: 'changed' }], seen: 'before' })
      const { change } = tk.signOut
      await settle(() => lines()[0] === change.changed('买一把剪刀'), 'the words', 750)
      engine!.device.data.spaces.find((s) => s.info.id === space)!.pages.find((p) => p.id === page.id)!.body =
        '买一把锯子\n'
      await again({ seen: 'after' })
      await settle(() => lines()[0] === change.changed('买一把锯子'), 'the words of now', 750)
    })

    it('but not where nothing is known, or nothing can be named', async () => {
      await remove({ items: [changed('A')], unread: true })
      expect(words()).toBe(tk.remove.unknown)
      expect(view()).toBeNull()
      await act(async () => engine!.says(space, { unread: false, items: [], gone: 'gone', seen: 'all of it' }))
      await click(button(tk.remove.confirm)!)
      await settle(() => words() === tk.remove.changed(tk.remove.gone), 'the question again', 750)
      expect(view()).toBeNull()
    })
  })

  // What a newer version of the app made is whole, and an update opens it: no answer here deletes it.
  describe('of a newer version of the app', () => {
    const newer = tk.signOut.newer
    const go = async (more: string[], does: (n: number) => void) => {
      await start({
        kept: true,
        path: () => '/me',
        online: () => false,
        shell: { calls: [...calls, ...more], answers: { 'account.signOut': () => does(leaves().length) } },
      })
      engine!.dead = true
      await settle(() => button(t.userMenu.signOut) !== undefined, 'the button', 750)
      await click(button(t.userMenu.signOut)!)
      await settle(() => title() === newer.title, 'the question', 750)
      expect(question()!.textContent).toContain(apiErrorText('newer', {}))
      expect(answer('delete')).toBeNull()
      expect(answer('send')).toBeNull()
    }

    it('leaves it on the device and signs out, where the app can', async () => {
      await go(['account.signOut.everything', 'account.signOut.leave'], (n) => void (n < 2 && refuse('newer')))
      expect(question()!.textContent).toContain(newer.stays)
      await click(answer('leave'))
      await settle(() => window.location.pathname === '/login', 'signed out', 750)
      expect(leaves()).toEqual([
        { keep: false, changes: 'send' },
        { keep: false, changes: 'leave' },
      ])
    })

    it.each(['failed', 'unsent'])('never asks about deleting after it, also when the app answers %s', async (word) => {
      await go(['account.signOut.everything', 'account.signOut.leave'], (n) => refuse(n < 2 ? 'newer' : word))
      await click(answer('leave'))
      await settle(() => document.querySelector('[data-sonner-toast]') !== null, 'that it failed', 750)
      expect(question()).toBeNull()
      expect(window.location.pathname).not.toBe('/login')
      expect(leaves().map((x) => (x as { changes: string }).changes)).toEqual(['send', 'leave'])
    })

    it('leaves the person signed in, where the app cannot', async () => {
      await go(['account.signOut.everything'], () => refuse('newer'))
      expect(question()!.textContent).not.toContain(newer.stays)
      expect(answer('leave')).toBeNull()
      await click(answer('keep'))
      await settle(() => question() === null, 'the question to go', 750)
      expect(window.location.pathname).not.toBe('/login')
      expect(leaves()).toHaveLength(1)
      expect(document.querySelector('[data-sonner-toast]')).toBeNull()
    })

    // One change of it is enough, in an account that opens: the list with its button to delete is never shown.
    it('is asked about at once for one change, without a list', async () => {
      const items = [changed('A'), { page: 'B', kind: 'newer' }]
      await start({
        kept: true,
        path: () => '/me',
        online: () => false,
        shell: { calls: [...calls, 'account.signOut.everything', 'account.signOut.leave'] },
      })
      await act(async () => engine!.says(space, { items }))
      await settle(() => button(t.userMenu.signOut) !== undefined, 'the button', 750)
      await click(button(t.userMenu.signOut)!)
      await settle(() => question() !== null, 'the question', 750)
      expect(title()).toBe(newer.title)
      expect(question()!.textContent).toContain(apiErrorText('newer', {}))
      expect(answer('delete')).toBeNull()
      expect(answer('send')).toBeNull()
      expect(leaves()).toEqual([])
      await click(answer('leave'))
      await settle(() => window.location.pathname === '/login', 'signed out', 750)
      expect(leaves()).toEqual([{ keep: false, changes: 'leave' }])
      expect(engine!.agreed.size).toBe(0)
    })

    it('is not of a space that is being removed', async () => {
      await start({ kept: true, path: () => '/me', online: () => false, shell: { calls } })
      await act(async () => engine!.says(space, { items: [{ page: 'B', kind: 'newer' }] }))
      await act(async () => engine!.says(space, { copy: { state: 'removing' } }))
      await settle(() => button(t.userMenu.signOut) !== undefined, 'the button', 750)
      await click(button(t.userMenu.signOut)!)
      await settle(() => question() !== null || leaves().length > 0, 'an answer', 750)
      expect(title()).not.toBe(newer.title)
    })

    it('is asked about too when it comes while the list is there', async () => {
      await begin({ items: [changed('A')] }, () => undefined, ['account.signOut.leave'])
      await act(async () => engine!.says(space, { items: [changed('A'), { page: 'B', kind: 'newer' }] }))
      await click(answer('delete'))
      await settle(() => title() === newer.title, 'the question', 750)
      expect(answer('delete')).toBeNull()
      expect(leaves()).toEqual([])
      expect(engine!.agreed.size).toBe(0)
    })

    it('is said also after the person had it deleted, and once only', async () => {
      await begin({ items: [changed('A')] }, () => refuse('newer'), ['account.signOut.leave'])
      await click(answer('delete'))
      await settle(() => title() === newer.title, 'the question', 750)
      expect(answer('delete')).toBeNull()
      await click(answer('leave'))
      await settle(() => question() === null, 'the question to go', 750)
      expect(document.querySelector('[data-sonner-toast]')!.textContent).toBe(apiErrorText('newer', {}))
      expect(leaves().map((x) => (x as { changes: string }).changes)).toEqual(['discard', 'leave'])
    })
  })

  it('is so for a space that is removed from the device', async () => {
    let refusals = 0
    await start({
      kept: true,
      path: () => `/s/${space}/`,
      online: () => false,
      shell: { answers: { 'copies.set': () => void (refusals++ < 5 && refuse('unsent')) } },
    })
    const says = (what: Parameters<FakeEngine['says']>[1]) => act(async () => engine!.says(space, what))
    const words = () => $('[data-question] [data-slot="alert-dialog-description"]')?.textContent
    await says({ items: [changed('A')] })
    const trigger = () => $('[data-slot="space-capsule"], [data-slot="switcher"]')
    await settle(() => trigger() !== null, 'the switcher', 750)
    await click(trigger()!)
    const row = () => $('[data-menu="space"] [role="menuitemcheckbox"]')
    await settle(() => row()?.getAttribute('aria-checked') === 'true', 'the row', 750)
    await click(row()!)
    await settle(() => words() === tk.remove.text, 'the question', 750)
    await says({ items: [changed('A'), changed('B')] })
    await click(button(tk.remove.confirm)!)
    await settle(() => words() === tk.remove.changed(tk.remove.text), 'the question again', 750)
    expect(engine!.agreed.get(space)).toEqual(seen(changed('A')))
    await says({ items: [changed('A'), changed('B')], gone: 'gone', seen: 'all of it' })
    await click(button(tk.remove.confirm)!)
    await settle(() => words() === tk.remove.changed(tk.remove.gone), 'the question of all of it', 750)
    expect(engine!.agreed.get(space)).toEqual(seen(changed('A'), changed('B')))
    await says({ unread: true })
    await click(button(tk.remove.confirmAll)!)
    await settle(() => words() === tk.remove.changed(tk.remove.unknown), 'the last question', 750)
    expect(engine!.agreed.get(space)).toEqual({ seen: 'all of it' })
    await says({ unread: false, gone: undefined, items: [], beside: 2, seen: 'beside' })
    await click(button(tk.remove.confirm)!)
    await settle(() => words() === tk.remove.changed(tk.remove.beside), 'the question of what is beside it', 750)
    await click(button(tk.remove.confirmAll)!)
    await settle(() => sets().length === 6, 'the last word', 750)
    expect(engine!.agreed.get(space)).toEqual({ seen: 'beside' })
    expect(sets().at(-1)).toEqual({ space, keep: false, sure: true })
  })
})
