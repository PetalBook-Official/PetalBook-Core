// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import {
  doneShared,
  has,
  hasEvent,
  inDevicePlace,
  inShell,
  keepsSpaces,
  listPlaces,
  listShared,
  onAppFocus,
  onMenuCommand,
  onInsets,
  onNavBack,
  onNavOpen,
  onNavSelect,
  onShareWaiting,
  openPlace,
  openReminderSettings,
  openShareSheet,
  popupMenu,
  printPage,
  printsHere,
  remindsByShell,
  setNavBar,
  setReminders,
  setShareTargets,
  sharedFileAddress,
  setNavLayers,
  setShellLanguage,
  sharesPdf,
  setShellTheme,
  shellGoesBack,
  setTitleBar,
  enablePush,
  keepNotices,
  onNoticesChanged,
  pushState,
} from './shell'

let fake: FakeShell | null = null
afterEach(() => {
  fake?.remove()
  fake = null
})

const bar = { height: 55, color: '#ffffff', symbolColor: '#000000' }

describe('in a browser', () => {
  it('has no calls, and each wrapper does nothing', async () => {
    expect(inShell()).toBe(false)
    expect(has('titlebar.set')).toBe(false)
    expect(hasEvent('app.focus')).toBe(false)
    await expect(setTitleBar(bar)).resolves.toBeUndefined()
    await expect(popupMenu({ x: 1, y: 2 })).resolves.toBeUndefined()
    expect(() => setShellTheme('dark')).not.toThrow()
    expect(onAppFocus(() => {})).toBeNull()
  })

  it('is what an object of another bridge or shape counts as', () => {
    fake = installFakeShell({ bridge: 2 })
    expect(inShell()).toBe(false)
    expect(has('titlebar.set')).toBe(false)
    ;(window as { petalbookShell?: unknown }).petalbookShell = { bridge: 1 }
    expect(inShell()).toBe(false)
  })
})

describe('in a shell', () => {
  it('makes only the calls the shell lists', async () => {
    fake = installFakeShell({ calls: ['theme.set', 'language.set'] })
    expect(inShell()).toBe(true)
    await setTitleBar(bar)
    setShellTheme('dark')
    setShellLanguage('zh-CN')
    expect(fake.calls).toEqual([
      { name: 'theme.set', payload: { mode: 'dark' } },
      { name: 'language.set', payload: { tag: 'zh-CN' } },
    ])
  })

  it('swallows a call that fails', async () => {
    fake = installFakeShell({ reject: true })
    await expect(setTitleBar(bar)).resolves.toBeUndefined()
    await expect(popupMenu({ x: 1, y: 2 })).resolves.toBeUndefined()
    expect(() => setShellTheme('light')).not.toThrow()
    expect(fake.calls).toHaveLength(3)
  })

  it('hands on app.focus when the shell sends it, and stops when asked', () => {
    fake = installFakeShell({ events: ['app.focus'] })
    const seen = vi.fn()
    const off = onAppFocus(seen)!
    fake.emit('app.focus', { focused: false })
    fake.emit('app.focus', { nonsense: 1 })
    off()
    fake.emit('app.focus', { focused: true })
    expect(seen.mock.calls).toEqual([[false]])
  })

  it('hands on a command of the menu bar by its id', () => {
    fake = installFakeShell()
    expect(onMenuCommand(() => {})).toBeNull()
    fake.remove()
    fake = installFakeShell({ events: ['menu.command'] })
    const seen = vi.fn()
    onMenuCommand(seen)
    fake.emit('menu.command', { id: 'preferences' })
    fake.emit('menu.command', { nonsense: 1 })
    fake.emit('menu.command')
    expect(seen.mock.calls).toEqual([['preferences']])
  })
})

describe('printing', () => {
  it("is the browser's own in a browser, and in a desktop's window", async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    expect(printsHere()).toBe(true)
    await printPage()
    fake = installFakeShell()
    expect(printsHere()).toBe(true)
    await printPage()
    expect(print).toHaveBeenCalledTimes(2)
    expect(fake.calls).toEqual([])
    print.mockRestore()
  })

  it.each(['ios', 'android'] as const)(
    'is there on %s only where the shell lists page.print, and is asked of it',
    async (platform) => {
      const print = vi.spyOn(window, 'print').mockImplementation(() => {})
      fake = installFakeShell({ platform, calls: ['theme.set'] })
      expect(printsHere()).toBe(false)
      await printPage()
      expect(fake.calls).toEqual([])
      fake.remove()
      fake = installFakeShell({ platform, calls: ['page.print'] })
      expect(printsHere()).toBe(true)
      await printPage()
      expect(fake.calls).toEqual([{ name: 'page.print', payload: {} }])
      expect(print).not.toHaveBeenCalled()
      print.mockRestore()
    },
  )
})

describe('spaces kept on the device', () => {
  it.each(['desktop', 'ios', 'android'] as const)('are there on %s where the shell lists them', (platform) => {
    fake = installFakeShell({ platform, calls: ['copies.set'], events: ['copies.changed'] })
    expect(keepsSpaces()).toBe(true)
    fake.remove()
    // A list of the copies alone is no engine for the page.
    fake = installFakeShell({ platform, calls: ['copies.list'], events: ['copies.changed'] })
    expect(keepsSpaces()).toBe(false)
    fake.remove()
    fake = installFakeShell({ platform, calls: ['copies.set'] })
    expect(keepsSpaces()).toBe(false)
  })
})

describe('the bar at the bottom', () => {
  const state = { active: 'home', visible: true, unread: 2, canCreate: true }

  it('is told to a shell that draws it, and to no other', () => {
    fake = installFakeShell({ calls: ['theme.set'] })
    setNavBar(state)
    expect(fake.calls).toEqual([])
    fake.remove()
    fake = installFakeShell({ calls: ['nav.bar'] })
    setNavBar(state)
    expect(fake.calls).toEqual([{ name: 'nav.bar', payload: state }])
  })

  it('hands on a press and the insets, and nothing of another shape', () => {
    expect(onNavSelect(() => {})).toBeNull()
    expect(onInsets(() => {})).toBeNull()
    fake = installFakeShell({ events: ['nav.select', 'insets'] })
    const pressed = vi.fn()
    const room = vi.fn()
    const offs = [onNavSelect(pressed)!, onInsets(room)!]
    fake.emit('nav.select', { id: 'me' })
    fake.emit('nav.select', { id: 3 })
    fake.emit('nav.select', null)
    fake.emit('insets', { top: 0, right: 0, bottom: 83, left: 0 })
    fake.emit('insets', { bottom: 34, right: 84, row: { top: 20 }, corner: 'round' })
    fake.emit('insets', { bottom: -1 })
    fake.emit('insets', {})
    offs.forEach((off) => off())
    fake.emit('nav.select', { id: 'home' })
    fake.emit('insets', { bottom: 1 })
    expect(pressed.mock.calls).toEqual([['me']])
    expect(room.mock.calls).toEqual([
      [{ top: 0, right: 0, bottom: 83, left: 0, row: null, controls: null, corner: 0, bar: 'bottom' }],
      [{ top: 0, right: 84, bottom: 34, left: 0, row: null, controls: null, corner: 0, bar: 'bottom' }],
    ])
  })
})

describe("the system's window buttons in the insets", () => {
  it('are taken with their row, and as not there where that makes no sense', () => {
    fake = installFakeShell({ events: ['insets'] })
    const got: unknown[] = []
    onInsets((insets) => got.push(insets.controls))
    const say = (controls: unknown) => fake!.emit('insets', { bottom: 0, top: 53, controls })
    const whole = { top: 10, height: 43, left: 66, right: 0 }
    say(whole)
    say({ top: 10, height: 43, right: 66, left: 'x' })
    const none = [undefined, null, 66, {}, { ...whole, left: 0 }, { ...whole, height: 0 }, { ...whole, top: -1 }]
    none.forEach(say)
    say({ left: 66 })
    say({ ...whole, left: NaN })
    expect(got).toEqual([whole, { top: 10, height: 43, left: 0, right: 66 }, ...Array(none.length + 2).fill(null)])
  })
})

describe('the way back from layers', () => {
  it("is the shell's only where it lists both the call and the event", () => {
    expect(shellGoesBack()).toBe(false)
    for (const only of [{ calls: ['nav.layers'] }, { events: ['nav.back'] }]) {
      fake = installFakeShell(only)
      expect(shellGoesBack()).toBe(false)
      fake.remove()
    }
    fake = installFakeShell({ calls: ['nav.layers'], events: ['nav.back'] })
    expect(shellGoesBack()).toBe(true)
    setNavLayers(true)
    expect(fake.calls).toEqual([{ name: 'nav.layers', payload: { open: true } }])
    fake.remove()
    fake = installFakeShell({ calls: ['theme.set'] })
    setNavLayers(true)
    expect(fake.calls).toEqual([])
  })

  it('hands on nav.back with the moment the finger came down and its own number, when they are numbers', () => {
    expect(onNavBack(() => {})).toBeNull()
    fake = installFakeShell({ events: ['nav.back'] })
    const seen = vi.fn()
    const off = onNavBack(seen)!
    fake.emit('nav.back', { began: 1700000000000, n: 7 })
    fake.emit('nav.back', { n: 8 })
    fake.emit('nav.back', { began: '5', n: '9' })
    fake.emit('nav.back', { began: Infinity })
    fake.emit('nav.back', null)
    off()
    fake.emit('nav.back', {})
    expect(seen.mock.calls).toEqual([[1700000000000, 7], [undefined, 8], ...Array(3).fill([undefined, undefined])])
  })
})

describe('places', () => {
  const calls = ['places.list', 'places.open']

  it('are none where the shell does not list both calls, or fails', async () => {
    await expect(listPlaces()).resolves.toEqual([])
    await expect(openPlace('local')).resolves.toBe('failed')
    fake = installFakeShell({ calls: ['places.list'], answers: { 'places.list': [{ id: 'local', kind: 'local' }] } })
    await expect(listPlaces()).resolves.toEqual([])
    fake.remove()
    fake = installFakeShell({ calls, reject: true })
    await expect(listPlaces()).resolves.toEqual([])
    await expect(openPlace('local')).resolves.toBe('failed')
  })

  it('are read as they are meant, and what is no place is passed over', async () => {
    fake = installFakeShell({
      calls,
      answers: {
        'places.list': [
          { id: 'local', kind: 'local', name: '', used: true },
          { id: 'account', kind: 'account' },
          { id: 'x', kind: 'other' },
          null,
        ],
      },
    })
    await expect(listPlaces()).resolves.toEqual([
      { id: 'local', kind: 'local', name: '', used: true },
      { id: 'account', kind: 'account', name: '', used: false },
    ])
  })

  it('opens one, with a path only when there is one', async () => {
    fake = installFakeShell({ calls })
    await expect(openPlace('local')).resolves.toBe('opened')
    await expect(openPlace('account', '/login')).resolves.toBe('opened')
    expect(fake.calls).toEqual([
      { name: 'places.open', payload: { id: 'local' } },
      { name: 'places.open', payload: { id: 'account', path: '/login' } },
    ])
  })

  it('tells what a newer version of the app made from another failure', async () => {
    fake = installFakeShell({
      calls,
      answers: { 'places.open': () => Promise.reject(Object.assign(new Error(), { code: 'newer' })) },
    })
    await expect(openPlace('local')).resolves.toBe('newer')
  })

  it("is this device only in a phone's local place", () => {
    expect(inDevicePlace()).toBe(false)
    // The stand-in is in the local place: a desktop's is served by its own engine, below /api.
    fake = installFakeShell()
    expect(inDevicePlace()).toBe(false)
    fake.remove()
    fake = installFakeShell({ platform: 'ios' })
    expect(inDevicePlace()).toBe(false)
    fake.remove()
    fake = installFakeShell({ platform: 'ios', place: 'local' })
    expect(inDevicePlace()).toBe(true)
  })
})

describe('reminders', () => {
  const calls = ['reminders.set', 'reminders.settings']
  const item = { id: '019438a2c1f000002a', at: '2026-12-28T01:00:00Z', title: 'Pay', body: '', path: '/todos' }

  it('are none where the shell does not list both calls, fails, or answers something else', async () => {
    await expect(setReminders([item])).resolves.toBeNull()
    expect(onNavOpen(() => {})).toBeNull()
    fake = installFakeShell({ calls: ['reminders.set'] })
    expect(remindsByShell()).toBe(false)
    fake.remove()
    fake = installFakeShell({ calls, reject: true })
    await expect(setReminders([item])).resolves.toBeNull()
    fake.remove()
    fake = installFakeShell({ calls })
    await expect(setReminders([item])).resolves.toBeNull()
  })

  it('go as a whole list, asking only when told to, and settings open', async () => {
    fake = installFakeShell({ calls, answers: { 'reminders.set': { notices: 'off', exact: false } } })
    await expect(setReminders([item])).resolves.toEqual({ notices: 'off', exact: false })
    await setReminders([], true)
    await setReminders([], false, '2026-12-22T09:00:00.123Z')
    openReminderSettings('exact')
    expect(fake.calls).toEqual([
      { name: 'reminders.set', payload: { items: [item] } },
      { name: 'reminders.set', payload: { items: [], ask: true } },
      { name: 'reminders.set', payload: { items: [], asOf: '2026-12-22T09:00:00.123Z' } },
      { name: 'reminders.settings', payload: { of: 'exact' } },
    ])
  })

  it('open only an address of the interface', () => {
    fake = installFakeShell({ events: ['nav.open'] })
    const seen = vi.fn()
    onNavOpen(seen)
    for (const path of ['/todos', '//elsewhere', 'https://elsewhere', 5]) fake.emit('nav.open', { path })
    expect(seen.mock.calls).toEqual([['/todos']])
  })
})

describe('push', () => {
  const calls = ['push.state', 'push.enable', 'notices.keep']

  it('is unknown where the shell does not list both calls, fails, or answers something else', async () => {
    await expect(pushState()).resolves.toBeNull()
    keepNotices(['1'])
    expect(onNoticesChanged(() => {})).toBeNull()
    fake = installFakeShell({ calls: ['push.state'], answers: { 'push.state': { state: 'on' } } })
    await expect(pushState()).resolves.toBeNull()
    fake.remove()
    fake = installFakeShell({ calls, reject: true })
    await expect(enablePush()).resolves.toBeNull()
    fake.remove()
    fake = installFakeShell({ calls, answers: { 'push.state': { state: 'later' } } })
    await expect(pushState()).resolves.toBeNull()
  })

  it('says how it stands, is turned on, and hears of notices', async () => {
    const answers = { 'push.state': { state: 'unasked' }, 'push.enable': { state: 'on' } }
    fake = installFakeShell({ calls, events: ['notices.changed'], answers })
    await expect(pushState()).resolves.toBe('unasked')
    await expect(enablePush()).resolves.toBe('on')
    keepNotices(['019354a1b2c3000007'])
    expect(fake.calls.map((c) => c.name)).toEqual(calls)
    expect(fake.calls[2]!.payload).toEqual({ unread: ['019354a1b2c3000007'] })
    const seen = vi.fn()
    onNoticesChanged(seen)
    fake.emit('notices.changed')
    expect(seen).toHaveBeenCalledOnce()
  })
})

describe('sending through the system', () => {
  const out = { title: 'Notes', url: 'https://book.example/p', at: { x: 1, y: 2, width: 3, height: 4 } }

  it('hands the shell what it was given, and says when the sheet is open', async () => {
    fake = installFakeShell({ calls: ['share.open'] })
    await expect(openShareSheet(out)).resolves.toBeNull()
    expect(fake.calls).toEqual([{ name: 'share.open', payload: out }])
  })

  it('makes a PDF only where the shell says it can', async () => {
    fake = installFakeShell({ calls: ['share.open'] })
    expect(sharesPdf()).toBe(false)
    fake.remove()
    fake = installFakeShell({ calls: ['share.open', 'share.open.pdf'] })
    expect(sharesPdf()).toBe(true)
    await openShareSheet({ pdf: { name: 'a.pdf' }, at: out.at })
    expect(fake.calls).toEqual([{ name: 'share.open', payload: { pdf: { name: 'a.pdf' }, at: out.at } }])
  })

  it('names why it did not, and calls nothing a shell does not list', async () => {
    fake = installFakeShell({ calls: [] })
    await expect(openShareSheet(out)).resolves.toBe('failed')
    expect(fake.calls).toEqual([])
    for (const code of ['denied', 'offline', 'gone', 'too_large', 'disk_full', 'something', undefined]) {
      fake.remove()
      fake = installFakeShell({
        calls: ['share.open'],
        answers: {
          'share.open': () => {
            throw { code }
          },
        },
      })
      await expect(openShareSheet(out)).resolves.toBe(code === 'something' || !code ? 'failed' : code)
    }
  })
})

describe('shared content', () => {
  const item = { id: 'a-1', at: 5, checked: true, to: { kind: 'space', space: 's' }, text: 'kept', files: [] }

  it('is none without all of the two calls and the event', async () => {
    fake = installFakeShell({ calls: ['share.list', 'share.done'] })
    await expect(listShared()).resolves.toBeNull()
    await expect(doneShared('a-1')).resolves.toBe(false)
    expect(onShareWaiting(() => {})).toBeNull()
    expect(fake.calls).toEqual([])
  })

  it('is listed oldest first, told of, and deleted only when said', async () => {
    fake = installFakeShell({ shared: [item] })
    const seen = vi.fn()
    onShareWaiting(seen)
    fake.share({ id: 'b', at: 1, checked: false, files: [{ n: 0, name: 'x.png', type: 'image/png', size: 9 }] })
    expect(seen).toHaveBeenCalledWith(2)
    await expect(listShared()).resolves.toEqual([
      { id: 'b', at: 1, checked: false, files: [{ n: 0, name: 'x.png', type: 'image/png', size: 9 }] },
      item,
    ])
    await expect(doneShared('b')).resolves.toBe(true)
    expect(fake.outbox()).toEqual([item])
    expect(sharedFileAddress('a-1', 2)).toBe('/device/share/a-1/2')
  })

  it('keeps what it can of an item that is wrong, and never takes it as looked at', async () => {
    fake = installFakeShell({
      shared: [
        { ...item, id: 'no-space', to: undefined },
        { ...item, id: 'bad-link', url: 'petalbook://app/p' },
        { ...item, id: 'bad-file', files: [{ n: -1 }] },
        { ...item, id: 'Not/An/Id' },
      ],
    })
    const items = await listShared()
    expect(items?.map((i) => [i.id, i.checked, i.text, i.url])).toEqual([
      ['no-space', false, 'kept', undefined],
      ['bad-link', false, 'kept', undefined],
      ['bad-file', false, 'kept', undefined],
    ])
  })

  it('takes a destination only in one of its two shapes', async () => {
    const tos: [string, unknown, unknown][] = [
      ['drop', { kind: 'drop', space: 'x' }, { kind: 'drop' }],
      ['inbox', { kind: 'space', space: 's', more: 1 }, { kind: 'space', space: 's' }],
      ['root', { kind: 'space', space: 's', folder: '' }, { kind: 'space', space: 's', folder: '' }],
      ['folder', { kind: 'space', space: 's', folder: 'a/b' }, { kind: 'space', space: 's', folder: 'a/b' }],
      ['old', 's', undefined],
      ['none', undefined, undefined],
      ['other', { kind: 'page', space: 's' }, undefined],
      ['nameless', { kind: 'space', space: '' }, undefined],
      ['odd', { kind: 'space', space: 's', folder: 3 }, undefined],
    ]
    fake = installFakeShell({ shared: tos.map(([id, to], at) => ({ ...item, id, at, to })) })
    const items = await listShared()
    expect(items?.map((i) => [i.id, i.to, i.checked])).toEqual(tos.map(([id, , to]) => [id, to, to !== undefined]))
  })

  it('knows nothing where the shell fails or answers something else', async () => {
    fake = installFakeShell({ shared: [], answers: { 'share.list': 'no' } })
    await expect(listShared()).resolves.toBeNull()
  })

  it('tells the shell at most 50 spaces with short names, and 5 of their folders', async () => {
    fake = installFakeShell({ calls: ['share.targets'] })
    const spaces = Array.from({ length: 60 }, (_, i) => ({ id: `${i}`, name: 'n'.repeat(300) }))
    const long = 'f'.repeat(1025)
    const folders = [
      { space: '55', folder: 'of a space left out' },
      { space: '1', folder: long },
      ...Array.from({ length: 7 }, (_, i) => ({ space: '1', folder: `f${i}` })),
    ]
    const drop = { maxFile: 100, room: 0, days: 0 as const }
    const chosen = { files: { kind: 'drop' as const }, text: { kind: 'space' as const, space: '1' } }
    await setShareTargets({ drop, spaces, folders, chosen, maxFile: 10 })
    const sent = fake.calls[0].payload as Required<Parameters<typeof setShareTargets>[0]>
    expect([sent.spaces.length, sent.spaces[0].name.length, sent.maxFile]).toEqual([50, 200, 10])
    expect([sent.drop, sent.chosen]).toEqual([drop, chosen])
    expect(sent.folders.map((f) => f.folder)).toEqual(['f0', 'f1', 'f2', 'f3', 'f4'])
  })

  it('tells no drop area and no folders where there are none', async () => {
    fake = installFakeShell({ calls: ['share.targets'] })
    await setShareTargets({ spaces: [] })
    expect(fake.calls[0].payload).toStrictEqual({ spaces: [] })
  })
})
