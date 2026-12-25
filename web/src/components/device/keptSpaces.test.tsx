// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FixtureServer } from '@/api/fixtures/server'
import type { Page } from '@/api/types'
import { tk } from '@/i18n/kept'
import { to } from '@/i18n/onboard'
import { t } from '@/i18n'
import { forgetPlaces } from '@/lib/navPlaces'
import { fakeEngine, type FakeEngine } from '@/testing/fakeEngine'
import { click, installDomShims, settle } from '@/testing/harness'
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
  it('is a step of the tour, on, and is kept once the step is left', async () => {
    await start({ tour: true })
    await settle(() => $('[data-slot="tour"]') !== null, 'the tour')
    await settle(() => $('[data-slot="tour-progress"]')!.textContent!.includes('8'), 'the step more', 750)
    await click(button(to.tour.next)!)
    await settle(() => $('[data-slot="keep-switch"]') !== null, 'the switch')
    expect($('[data-slot="keep-switch"] [role="switch"]')!.getAttribute('aria-checked')).toBe('true')
    expect(sets()).toEqual([])
    await click(button(to.tour.next)!)
    await settle(() => sets().length === 1, 'the call')
    expect(sets()).toEqual([{ space, keep: true }])
    expect(asked()).toBe('1')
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
    expect(rows[0].querySelector('a')!.getAttribute('href')).toContain(id)
    expect(rows[2].querySelector('a')).toBeNull()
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

describe('signing out with changes in a kept space', () => {
  const answer = (which: string) =>
    $(`[data-slot="sign-out-question"] [data-answer="${which}"]`) as HTMLButtonElement | null
  const leaves = () => engine!.shell.calls.filter((c) => c.name === 'account.signOut').map((c) => c.payload)
  const signOut = async (o: Start = {}, items?: Record<string, unknown>[]) => {
    // (Not sent by itself before it is asked.)
    let sends = false
    await start({
      kept: true,
      path: () => '/me',
      online: () => sends,
      ...o,
      shell: { calls: ['account.signOut', 'account.signOut.keep', ...(o.shell?.calls ?? [])], ...o.shell },
    })
    if (items) await act(async () => engine!.says(space, { items }))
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
    expect($('[data-slot="sign-out-texts"]')!.textContent).toContain('一页')
    expect(answer('keep')!.disabled).toBe(true)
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

  it('has them saved as files by an app that can', async () => {
    await signOut({ shell: { calls: ['account.signOut', 'account.signOut.keep', 'account.signOut.export'] } })
    await click(answer('export'))
    await settle(() => leaves().length === 1, 'signed out', 750)
    expect(leaves()).toEqual([{ keep: false, changes: 'export' }])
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
