// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import type { Page } from '@/api/types'
import { draftRef, saveDraft } from '@/editor/draftStore'
import { t } from '@/i18n'
import { tk } from '@/i18n/kept'
import { forgetPlaces } from '@/lib/navPlaces'
import { fakeEngine, type FakeEngine } from '@/testing/fakeEngine'
import { click, installDomShims, settle } from '@/testing/harness'
import { ours } from '@/testing/ours'
import { openApp, type PhoneApp } from '@/testing/phoneApp'
import { serverPatience } from './changeVersions'

// What one change is, both versions of it: from the list of the changes of a space, and from the two questions before
// they are deleted.

beforeAll(async () => {
  installDomShims()
  // (Read once, which takes a busy machine longer than a test waits.)
  await import('./ChangeText')
})

let app: PhoneApp | undefined
let engine: FakeEngine | undefined
let space = ''
let id = ''
beforeEach(() => {
  localStorage.clear()
  forgetPlaces()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(async () => {
  await app?.close()
  engine?.remove()
  app = engine = undefined
  window.history.replaceState(null, '', '/')
})

const $ = (sel: string) => document.querySelector<HTMLElement>(sel)
const button = (words: string) =>
  [...document.querySelectorAll<HTMLElement>('button, a')].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === words && !b.closest('[hidden]'),
  )
const view = () => $('[data-slot="change-view"]')
const list = () => $('[data-slot="device-changes"]')
const shown = (el: Element | null | undefined) => !!el && !el.closest('[hidden]')
const row = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('li button')].find((b) => b.textContent!.includes(name))!
const escape = () =>
  act(async () => {
    const on = document.activeElement ?? document.body
    on.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  })
const looks = () => engine!.asked.filter((x) => x.path.includes('/unsent/item?'))

async function start(path: () => string = () => `/s/${space}/recent`, answers: Record<string, unknown> = {}) {
  app = await openApp((fx) => {
    space = (fx.data.spaces.find((s) => s.info.personal) ?? fx.data.spaces[0]).info.id
    const body = '第一段不变。\n\n第二段原来的字。\n'
    id = (fx.on(space)('POST', '/pages', { folder: '', meta: { title: '一页', tags: ['旧'] }, body }).body as Page).id
    engine = fakeEngine(fx, {
      online: () => false,
      shell: { calls: ['account.signOut', 'account.signOut.keep'], answers },
    })
    engine.keep(space)
    globalThis.fetch = engine.wire(globalThis.fetch)
    return path()
  })
}
const page = () => engine!.device.data.spaces.find((s) => s.info.id === space)!.pages.find((p) => p.id === id)!
const write = (what: () => void) =>
  act(async () => {
    what()
    engine!.changed()
  })
async function openList() {
  // (There is a notice, which opens the list, only of what the person has to know.)
  await act(async () =>
    engine!.says(space, { conflicts: [{ kind: 'body', page: id, path: '一页.md', copyPage: 'C' }] }),
  )
  await settle(() => button(tk.notice.view) !== undefined, 'the notice', 750)
  await click(button(tk.notice.view)!)
  await settle(() => $('[data-slot="device-changes"] li') !== null, 'the rows')
}
async function look(name = '一页') {
  await click(row(name))
  await settle(() => view() !== null && !$('[data-slot="change-loading"]'), 'the change', 750)
}
const marked = (sel: string) => [...view()!.querySelectorAll(`.pb-diff ${sel}`)].map((x) => x.textContent).join('')

describe('a change in the list of a space', () => {
  // (First: lib/layers goes on from the history as the test before it left it.)
  it('goes back to the list first by the back of a phone', async () => {
    await start()
    // (Its layers are steps of the history, for which `lib/layers` asks this.)
    const media = window.matchMedia
    window.matchMedia = (q) => (q.includes(', (pointer: coarse)') ? { ...media(q), matches: true } : media(q))
    await write(() => Object.assign(page(), { body: '别的\n' }))
    await openList()
    await look()
    expect(window.history.state.layer).toBe(2)
    await act(async () => window.history.back())
    await settle(() => view() === null, 'the list', 750)
    expect(list()).not.toBeNull()
    await act(async () => window.history.back())
    await settle(() => list() === null, 'closed', 750)
  })

  it('is shown in the same window, what was added and what was removed', async () => {
    await start()
    await write(() => Object.assign(page(), { body: '第一段不变。\n\n第二段新写的字。\n' }))
    await openList()
    await look()
    await settle(() => marked('ins') !== '', 'the marks')
    expect(marked('ins')).toContain('新写')
    expect(marked('del')).toContain('原来')
    expect(view()!.textContent).toContain('第一段不变。')
    expect(shown($('[data-slot="device-changes-list"]'))).toBe(false)
    // It was looked at, and nothing agreed to.
    expect(looks()).toHaveLength(1)
    expect(engine!.agreed.size).toBe(0)
    expect(document.activeElement).toBe(button(tk.diff.back))
  })

  it('goes back to the list as it was, by its button and by Escape', async () => {
    await start()
    const items = Array.from({ length: 150 }, (_, i) => ({ page: `P${i}`, path: `题 ${i}.md`, kind: 'changed' }))
    await act(async () => engine!.says(space, { items, versions: { P120: { device: { meta: {}, body: '字\n' } } } }))
    await openList()
    await click(button(t.longList.showMore(100)) ?? button(t.longList.showMore(50))!)
    const body = $('[data-slot="device-changes"] [data-slot="dialog-body"]')!
    for (const back of [() => click(button(tk.diff.back)!), escape]) {
      body.scrollTop = 700
      await look('题 120')
      body.scrollTop = 0
      await back()
      await settle(() => view() === null, 'the list')
      expect(list()).not.toBeNull()
      expect(document.querySelectorAll('[data-slot="device-changes-list"] li')).toHaveLength(150)
      expect(body.scrollTop).toBe(700)
      expect(document.activeElement).toBe(row('题 120'))
    }
    await escape()
    await settle(() => list() === null, 'closed', 750)
  })

  it('opens the page from there', async () => {
    await start()
    await write(() => Object.assign(page(), { body: '别的\n' }))
    await openList()
    await look()
    const open = button(tk.diff.open)!
    expect(open.getAttribute('href')).toContain(id)
    await click(open)
    await settle(() => list() === null, 'closed', 750)
    expect(window.location.pathname).toContain(id)
  })

  it('says a title and tags apart from the text', async () => {
    await start()
    await write(() => Object.assign(page().meta, { title: '新题', tags: ['新'] }))
    await openList()
    const first = $('[data-slot="device-changes-list"] li')!
    await look(first.querySelector('p')!.textContent!)
    const head = view()!.querySelector(`[aria-label="${t.history.headerChanges}"]`)!
    expect(head.textContent).toContain(t.history.headerLabels.title)
    expect(head.textContent).toContain('新')
    expect(head.textContent).toContain(t.history.headerLabels.tags)
  })

  it('goes from one change to the next', async () => {
    await start()
    await write(() => Object.assign(page(), { body: '第一段变了。\n\n第二段新写的字。\n' }))
    await openList()
    const tall = vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(2000)
    onTestFinished(() => tall.mockRestore())
    await look()
    await settle(() => button(t.history.nextChange) !== undefined, 'the buttons')
    await click(button(t.history.nextChange)!)
    const first = view()!.querySelector('.pb-diff-current')
    expect(first).not.toBeNull()
    await click(button(t.history.nextChange)!)
    expect(view()!.querySelector('.pb-diff-current')).not.toBe(first)
    await click(button(t.history.prevChange)!)
    expect(view()!.querySelector('.pb-diff-current')).toBe(first)
  })

  it('has what did not change in one line, which opens it', async () => {
    await start()
    const all = (c: string) => Array.from({ length: 30 }, (_, i) => (i === 15 ? c : `第 ${i} 段。`)).join('\n\n') + '\n'
    const side = (c: string) => ({ path: '长.md', size: 9, meta: {}, body: all(c) })
    await act(async () =>
      engine!.says(space, {
        items: [{ page: 'L', path: '长.md', kind: 'changed' }],
        versions: { L: { server: side('原来的话。'), device: side('新写的话。') } },
      }),
    )
    await openList()
    await look('长')
    const folds = () => [...view()!.querySelectorAll<HTMLElement>('.pb-fold button')].map((b) => b.textContent)
    const gone = () => view()!.querySelectorAll('.pb-folded').length
    await settle(() => folds().length === 2, 'the lines')
    expect(folds()).toEqual([tk.diff.blocks(14, false), tk.diff.blocks(13, false)])
    expect(gone()).toBe(27)
    await click(view()!.querySelector<HTMLElement>('.pb-fold button')!)
    expect(folds()).toEqual([tk.diff.blocks(13, false)])
    expect(gone()).toBe(13)
    // The keyboard goes on from there.
    expect(document.activeElement!.textContent).toBe(tk.diff.blocks(14, false))
    // The same line by line.
    await click(button(t.history.raw)!)
    await settle(() => view()!.querySelector('.pb-rawdiff') !== null, 'the lines of text')
    expect(folds()).toEqual([tk.diff.lines(28), tk.diff.lines(26)])
    await click(view()!.querySelector<HTMLElement>('.pb-fold button')!)
    expect(folds()).toHaveLength(1)
    expect(document.activeElement!.textContent).toBe(tk.diff.lines(28))
  })

  it('shows all of a list that is one of another kind now', async () => {
    await start()
    const list = (sign: (i: number) => string) =>
      Array.from({ length: 9 }, (_, i) => `${sign(i)} 第 ${i} 项`).join('\n') + '\n'
    const side = (body: string) => ({ path: '单.md', size: 9, meta: {}, body })
    await act(async () =>
      engine!.says(space, {
        items: [{ page: 'L', path: '单.md', kind: 'changed' }],
        versions: { L: { server: side(list(() => '-')), device: side(list((i) => `${i + 1}.`)) } },
      }),
    )
    await openList()
    await look('单')
    await settle(() => view()!.querySelectorAll('ol li').length === 9, 'the list')
    expect(view()!.querySelector('.pb-folded, .pb-fold')).toBeNull()
  })

  const versions = async (item: object, given: object, name: string) => {
    await start()
    const { page: p, path } = item as { page?: string; path: string }
    await act(async () => engine!.says(space, { items: [item as never], versions: { [p ?? path]: given } }))
    await openList()
    await look(name)
  }

  it('is all new for a page that the server does not have', async () => {
    const device = { path: '新.md', size: 9, meta: { title: '新' }, body: '写的字\n' }
    await versions({ page: 'N', path: '新.md', kind: 'new' }, { device }, '新')
    expect(view()!.textContent).toContain(tk.diff.isNew)
    await settle(() => view()!.textContent!.includes('写的字'), 'the text')
    expect(view()!.querySelector('[data-diff]')).toBeNull()
  })

  it('is what a deleted page was, which cannot be opened', async () => {
    const server = { path: '旧.md', size: 9, meta: { title: '旧' }, body: '以前的字\n' }
    await versions({ page: 'D', path: '旧.md', kind: 'deleted' }, { server }, '旧')
    expect(view()!.textContent).toContain(tk.diff.isDeleted)
    expect(view()!.textContent).toContain('以前的字')
    expect(button(tk.diff.open)).toBeUndefined()
  })

  it('is both places of a page that was only moved', async () => {
    const same = { size: 9, meta: { title: '题' }, body: '字\n' }
    await versions(
      { page: 'M', path: '乙/丙/题.md', from: '题.md', kind: 'moved' },
      { server: { ...same, path: '题.md' }, device: { ...same, path: '乙/丙/题.md' } },
      '题',
    )
    const place = $('[data-slot="change-place"]')!.textContent
    expect(place).toContain(`${tk.diff.was}${tk.diff.top} / 题`)
    expect(place).toContain(`${tk.diff.now}乙 / 丙 / 题`)
    expect(view()!.textContent).toContain(t.history.onlyMoved)
  })

  it('is the name and the sizes of a file that is no page, and a picture itself', async () => {
    await versions(
      { path: '图/花.png', kind: 'changed' },
      { server: { path: '图/花.png', size: 1024 }, device: { path: '图/花.png', size: 2048 } },
      '花.png',
    )
    expect(view()!.textContent).toContain('花.png')
    expect(view()!.textContent).toContain('1 KB')
    expect(view()!.textContent).toContain('2 KB')
    expect(view()!.querySelector('img')!.getAttribute('src')).toMatch(/^\/device\/api\/spaces\//)
    expect(button(tk.diff.open)).toBeUndefined()
  })

  it.each([
    ['too_large', 'tooLarge'],
    ['not_text', 'notText'],
    ['missing', 'unreadable'],
  ] as const)('says why it cannot be shown (%s)', async (why, words) => {
    const server = { path: '大.md', size: 9, meta: {}, body: '字\n' }
    await versions(
      { page: 'B', path: '大.md', kind: 'changed' },
      { server, device: { path: '大.md', size: 9, why } },
      '大',
    )
    expect(view()!.textContent).toContain(tk.diff[words])
    expect(view()!.querySelector('.pb-diff')).toBeNull()
  })

  it('says so for a text that would take too long to compare', async () => {
    const side = (body: string) => ({ path: '长.md', size: body.length, meta: {}, body })
    await versions(
      { page: 'L', path: '长.md', kind: 'changed' },
      { server: side('字\n\n'.repeat(400_000)), device: side('别\n\n'.repeat(400_000)) },
      '长',
    )
    expect(view()!.textContent).toContain(tk.diff.tooLarge)
  })

  it('says that there is nothing of it any more', async () => {
    await start()
    await act(async () => engine!.says(space, { items: [{ page: 'G', path: '走.md', kind: 'changed' }] }))
    await openList()
    const through = globalThis.fetch
    globalThis.fetch = (input, init) =>
      String(input).includes('/unsent/item?')
        ? Promise.resolve(ours('{"error":"not_found"}', { status: 404 }))
        : through(input, init)
    await look('走')
    expect(view()!.textContent).toContain(tk.diff.gone)
  })

  it('still leads to the page when what is different cannot be shown', async () => {
    await start()
    await write(() => Object.assign(page(), { body: '别的\n' }))
    await openList()
    const through = globalThis.fetch
    globalThis.fetch = (input, init) =>
      String(input).includes('/unsent/item?')
        ? Promise.resolve(ours('{"error":"not_found"}', { status: 404 }))
        : through(input, init)
    await look()
    expect(view()!.textContent).toContain(tk.diff.gone)
    expect(button(tk.diff.open)!.getAttribute('href')).toContain(id)
  })

  it.each(['newer', 'unreadable'])('does not lead to a page that cannot be opened here (%s)', async (kind) => {
    await start()
    await act(async () =>
      engine!.says(space, {
        items: [{ kind, page: id, path: '一页.md' }],
        versions: { [id]: { server: undefined, device: { path: '一页.md', why: kind } } },
      }),
    )
    await openList()
    await look()
    expect(view()!.textContent).toContain(tk.diff[kind as 'newer' | 'unreadable'])
    expect(button(tk.diff.open)).toBeUndefined()
  })

  it('does not ask for what has no name, and says what a deleted page without its old text is', async () => {
    await start()
    await act(async () =>
      engine!.says(space, {
        items: [{ kind: 'unreadable' }, { kind: 'deleted', page: id, path: '一页.md' }],
        versions: { [id]: { server: { path: '一页.md', why: 'missing' }, device: undefined } },
      }),
    )
    await openList()
    const rows = document.querySelectorAll<HTMLElement>('[data-slot="device-changes-list"] li button')
    await click(rows[0])
    await settle(() => view()?.textContent?.includes(tk.diff.unreadable) ?? false, 'why')
    expect(looks()).toHaveLength(0)
    await escape()
    await settle(() => view() === null, 'the list', 750)
    await click(rows[1])
    await settle(() => view()?.textContent?.includes(tk.diff.deletedUnknown) ?? false, 'why it is not there')
    expect(view()!.textContent).not.toContain(tk.diff.unreadable)
    expect(button(tk.diff.open)).toBeUndefined()
  })

  it('says of what a newer version of the app wrote that an update opens it', async () => {
    await start()
    await act(async () =>
      engine!.says(space, {
        items: [{ kind: 'newer', page: id }],
        versions: { [id]: { server: { path: '一页.md', meta: {}, body: '一' }, device: { why: 'missing' } } },
      }),
    )
    await openList()
    await click(document.querySelector<HTMLElement>('[data-slot="device-changes-list"] li button')!)
    await settle(() => view()?.textContent?.includes(tk.diff.newer) ?? false, 'why')
    expect(view()!.textContent).not.toContain(tk.diff.unreadable)
  })

  it('leaves the keyboard in the window when its row has gone meanwhile', async () => {
    await start()
    await write(() => Object.assign(page(), { body: '别的\n' }))
    await openList()
    await look()
    await act(async () => engine!.says(space, { items: [] }))
    await settle(() => row('一页') === undefined, 'the row gone', 750)
    await escape()
    await settle(() => view() === null, 'the list', 750)
    expect(list()!.contains(document.activeElement)).toBe(true)
  })

  it('can be asked for again when the device did not answer', async () => {
    await start()
    await write(() => Object.assign(page(), { body: '别的\n' }))
    await openList()
    const through = globalThis.fetch
    globalThis.fetch = (input, init) =>
      String(input).includes('/unsent/item?')
        ? Promise.resolve(ours('{"error":"internal"}', { status: 500 }))
        : through(input, init)
    await look()
    expect(view()!.textContent).toContain(tk.diff.failed)
    globalThis.fetch = through
    await click(button(t.list.retry)!)
    await settle(() => view()!.querySelector('.pb-diff [data-diff]') !== null, 'the marks')
  })
})

describe('a change in the questions', () => {
  const answer = (which: string) => $(`[data-answer="${which}"]`)
  const calls = (name: string) => engine!.shell.calls.filter((c) => c.name === name)

  it('is looked at from the sign-out, which is still asked afterwards', async () => {
    await start(() => '/me')
    await write(() => Object.assign(page(), { body: '第一段不变。\n\n第二段新写的字。\n' }))
    await settle(() => button(t.userMenu.signOut) !== undefined, 'the button', 750)
    await click(button(t.userMenu.signOut)!)
    await settle(() => answer('delete') !== null, 'the question', 750)
    await click(button(tk.signOut.view)!)
    // What a screen reader says of the window, before and after.
    const dialog = () => $('[data-slot="sign-out-question"]')!
    const named = () =>
      ['aria-labelledby', 'aria-describedby']
        .map((a) => document.getElementById(dialog().getAttribute(a)!)?.textContent)
        .join()
    const name = named()
    expect(name).toContain(tk.signOut.title(1))
    for (const back of [() => click(button(tk.diff.leave)!), escape]) {
      await look()
      await settle(() => marked('ins').includes('新写'), 'the marks')
      expect(shown(answer('delete'))).toBe(false)
      expect(button(tk.diff.open)).toBeUndefined()
      await back()
      await settle(() => view() === null, 'the question again')
      expect(shown(answer('delete'))).toBe(true)
      expect(shown($('[data-slot="unsent-texts"]'))).toBe(true)
      expect(named()).toBe(name)
    }
    expect(calls('account.signOut')).toEqual([])
    expect(engine!.agreed.size).toBe(0)
  })

  it('is looked at before a space is removed from the device', async () => {
    const refuse = () => {
      throw Object.assign(new Error('unsent'), { code: 'unsent' })
    }
    await start(() => `/s/${space}/`, { 'copies.set': refuse })
    await write(() => Object.assign(page(), { body: '第一段不变。\n\n第二段新写的字。\n' }))
    const trigger = () => $('[data-slot="space-capsule"], [data-slot="switcher"]')
    await settle(() => trigger() !== null, 'the switcher', 750)
    await click(trigger()!)
    const item = () => $('[data-menu="space"] [role="menuitemcheckbox"]')
    await settle(() => item()?.getAttribute('aria-checked') === 'true', 'the row', 750)
    await click(item()!)
    await settle(() => $('[data-question]') !== null, 'the question', 750)
    await click(button(tk.signOut.view)!)
    await look()
    await settle(() => marked('ins').includes('新写'), 'the marks')
    expect(shown(answer('discard'))).toBe(false)
    await escape()
    await settle(() => view() === null, 'the question again')
    expect(shown(answer('discard'))).toBe(true)
    expect(calls('copies.set')).toHaveLength(1)
    expect(engine!.agreed.size).toBe(0)
  })

  describe('that is a text of this window', () => {
    const typed = async (server?: () => void, kept = false) => {
      await start(() => '/me')
      const who = app!.fx.data.auth.users[0].id
      const { rev } = app!.fx.on(space)('GET', `/pages/${id}`).body as Page
      if (!kept) engine!.device.data.spaces = []
      saveDraft(draftRef(who, space, id), {
        baseRev: rev,
        fields: { title: '一页', subtitle: '', tags: ['旧'], source: [] },
        bodyText: '第一段不变。\n\n第二段打的字。\n',
        savedAt: Date.now(),
        token: 'T',
        // It was typed on the page as the device has it, so the device is asked for the page.
        ...(kept && { device: true }),
      })
      server?.()
      await settle(() => button(t.userMenu.signOut) !== undefined, 'the button', 750)
      await click(button(t.userMenu.signOut)!)
      await settle(() => row('一页') !== undefined, 'the row', 750)
      await click(row('一页'))
    }

    it('is compared with the page of the server', async () => {
      await typed()
      await settle(() => view() !== null && marked('ins').includes('打'), 'the marks', 750)
      expect(marked('del')).toContain('原来')
    })

    it('is compared with the server also where the device has an unsent change of the page', async () => {
      await typed(() => {
        Object.assign(page(), { body: '第一段不变。\n\n第二段引擎里的字。\n' })
        engine!.changed()
      }, true)
      await settle(() => view() !== null && marked('ins').includes('打'), 'the marks', 750)
      expect(marked('del')).toContain('原来')
      expect(view()!.textContent).not.toContain('引擎里')
    })

    it('is shown without it when the server does not answer in time', async () => {
      const was = serverPatience.ms
      serverPatience.ms = 50
      try {
        await typed(() => {
          const through = globalThis.fetch
          globalThis.fetch = (input, init) =>
            String(input).includes(`/pages/${id}`)
              ? new Promise((_, no) => init?.signal?.addEventListener('abort', () => no(init.signal!.reason)))
              : through(input, init)
        })
        await settle(() => view()?.textContent?.includes(tk.diff.serverUnknown) ?? false, 'the text', 750)
        await settle(() => view()!.textContent!.includes('打的字'), 'what is here')
        expect(marked('ins')).toBe('')
      } finally {
        serverPatience.ms = was
      }
    })
  })
})
