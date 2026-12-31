// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ErrorCode } from '@/api/types'
import type { SaveSnapshot, SaveState } from '@/editor/saveController'
import type { SaveIcon, SaveLook } from './saveLook'

// The one icon and the one sentence for each case of saving (docs/design/editor-and-frontend.md, 8.3).

const NOW = Date.parse('2026-12-23T12:00:00Z')

async function load(lang: 'zh-CN' | 'en-US') {
  localStorage.setItem('pb.lang', lang)
  vi.resetModules()
  const { saveLook } = await import('./saveLook')
  const { ApiError } = await import('@/api/client')
  const { t } = await import('@/i18n')
  const error = (status: number, code: ErrorCode, message = 'boom', body?: unknown) =>
    Object.assign(new ApiError(status, code, message), body === undefined ? {} : { body })
  const errors = {
    offline: error(0, 'network', 'network'),
    unavailable: error(503, 'unavailable', 'x'),
    signedOut: error(401, 'unauthenticated', 'x'),
    quota: error(403, 'quota_exceeded', 'x'),
    big: error(413, 'file_too_large', 'x', { limit: 2048, size: 5120, name: 'a' }),
    other: error(400, 'invalid', 'boom'),
    fault: error(500, 'internal', 'boom'),
    newer: error(503, 'newer', 'x'),
    full: error(507, 'device_full', 'x'),
    // Something in between answered for the server (api/client): no refusal to read, only its status.
    gateway: Object.assign(error(0, 'network', 'network'), { answered: 502 }),
  }
  const look = (
    state: SaveState,
    more: {
      e?: keyof typeof errors
      draftSafe?: boolean
      kept?: boolean
      local?: boolean
      device?: boolean
      headerBroken?: boolean
      again?: SaveSnapshot['again']
      trying?: boolean
      away?: boolean
    } = {},
  ) =>
    saveLook({
      snapshot: { state, ...(more.e ? { error: errors[more.e] } : {}), ...(more.again ? { again: more.again } : {}) },
      trying: more.trying,
      away: more.away,
      draftSafe: more.draftSafe ?? false,
      kept: more.kept ?? true,
      local: more.local ?? false,
      device: more.device,
      headerBroken: more.headerBroken,
      savedAt: new Date(NOW).toISOString(),
      now: NOW,
    })
  return { look, t }
}

type Look = Awaited<ReturnType<typeof load>>['look']

// state, error, draftSafe: the icon on a server and on this computer, the tone, and what can be done.
const TABLE: [string, Parameters<Look>, SaveIcon, SaveIcon, SaveLook['tone'], SaveLook['action']][] = [
  ['saved', ['saved', { draftSafe: true }], 'cloud-check', 'laptop-minimal-check', 'muted', undefined],
  ['drafted', ['drafted', { draftSafe: true }], 'cloud-check', 'laptop-minimal-check', 'muted', undefined],
  ['dirty', ['dirty'], 'cloud-upload', 'laptop-minimal', 'muted', undefined],
  ['storing', ['storing'], 'cloud-upload', 'laptop-minimal', 'muted', undefined],
  ['committing', ['committing', { draftSafe: true }], 'cloud-upload', 'laptop-minimal', 'muted', undefined],
  ['offline', ['error', { e: 'offline' }], 'cloud-off', 'triangle-alert', 'warning', 'retry'],
  [
    'offline, draft kept',
    ['error', { e: 'offline', draftSafe: true }],
    'cloud-off',
    'triangle-alert',
    'warning',
    'retry',
  ],
  ['remote unavailable', ['error', { e: 'unavailable' }], 'cloud-alert', 'triangle-alert', 'warning', 'retry'],
  ['a fault of the server', ['error', { e: 'fault' }], 'cloud-alert', 'triangle-alert', 'warning', 'retry'],
  ['a gateway’s fault', ['error', { e: 'gateway' }], 'cloud-alert', 'triangle-alert', 'warning', 'retry'],
  [
    'a fault, tried again',
    ['error', { e: 'fault', again: 'later' }],
    'cloud-alert',
    'triangle-alert',
    'warning',
    'retry',
  ],
  [
    'a fault, a try is out',
    ['error', { e: 'fault', again: 'later', trying: true }],
    'cloud-upload',
    'laptop-minimal',
    'warning',
    'retry',
  ],
  [
    'a fault, and then nothing answers',
    ['error', { e: 'fault', again: 'offline' }],
    'cloud-off',
    'triangle-alert',
    'warning',
    'retry',
  ],
  [
    'a request that broke, the server is there',
    ['error', { e: 'offline', again: 'later' }],
    'cloud-alert',
    'triangle-alert',
    'warning',
    'retry',
  ],
  ['signed out', ['error', { e: 'signedOut' }], 'cloud-alert', 'triangle-alert', 'destructive', 'retry'],
  ['over the quota', ['error', { e: 'quota' }], 'cloud-alert', 'triangle-alert', 'warning', undefined],
  // Only an update of the app helps.
  ['of a newer app', ['error', { e: 'newer' }], 'cloud-alert', 'triangle-alert', 'warning', undefined],
  ['file too large', ['error', { e: 'big' }], 'cloud-alert', 'triangle-alert', 'destructive', 'retry'],
  ['another failure', ['error', { e: 'other' }], 'cloud-alert', 'triangle-alert', 'destructive', 'retry'],
  ['conflict', ['conflict'], 'cloud-alert', 'triangle-alert', 'warning', 'resolve'],
]

// The server cannot be reached: said also when nothing waits for it, but not over what needs the person.
const AWAY: [string, Parameters<Look>, SaveIcon, SaveLook['action']][] = [
  ['saved', ['saved', { draftSafe: true }], 'cloud-off', undefined],
  ['drafted', ['drafted', { draftSafe: true }], 'cloud-off', undefined],
  ['typing', ['dirty'], 'cloud-off', 'retry'],
  ['a version is out', ['committing', { draftSafe: true }], 'cloud-off', 'retry'],
  ['typing, kept nowhere', ['dirty', { kept: false }], 'cloud-upload', undefined],
  ['conflict', ['conflict'], 'cloud-alert', 'resolve'],
  ['signed out', ['error', { e: 'signedOut' }], 'cloud-alert', 'retry'],
  ['a header with a mistake', ['saved', { headerBroken: true }], 'cloud-alert', undefined],
]

beforeEach(() => localStorage.clear())

describe.each(['zh-CN', 'en-US'] as const)('the save state (%s)', (lang) => {
  it.each(TABLE)('%s', async (_, [state, more], server, local, tone, action) => {
    const { look } = await load(lang)
    for (const here of [false, true]) {
      const l = look(state, { ...more, local: here })
      expect(l.icon).toBe(here ? local : server)
      expect(l.tone).toBe(tone)
      expect(l.action).toBe(action)
      expect(l.text).not.toBe('')
      expect(l.text).not.toMatch(/浏览器|browser/i)
      if (here) expect(l.icon).not.toMatch(/cloud/)
    }
  })

  it.each(AWAY)('while away: %s', async (_, [state, more], icon, action) => {
    const { look } = await load(lang)
    const l = look(state, { ...more, away: true })
    expect(l.icon).toBe(icon)
    expect(l.action).toBe(action)
    if (icon === 'cloud-off') expect(l.text).toMatch(/^(离线|Offline)/)
    // There is no server to be away from on one's own computer.
    expect(look(state, { ...more, local: true, away: true })).toEqual(look(state, { ...more, local: true }))
  })

  it('says saved only of what the server or the engine has', async () => {
    const { look } = await load(lang)
    const saved = lang === 'zh-CN' ? /已保存到|已保存在/ : /^(Draft )?[Ss]aved/
    expect(look('saved').text).toMatch(saved)
    for (const local of [false, true])
      for (const l of [look('dirty', { local }), look('storing', { local }), look('error', { e: 'offline', local })])
        expect(l.text).not.toMatch(saved)
  })

  it('says that it is tried again by itself only where it is, and where the text is meanwhile', async () => {
    const { look } = await load(lang)
    const [auto, here] =
      lang === 'zh-CN' ? [/自动重试/, /此设备|这台电脑/] : [/automatically/, /this (device|computer)/]
    for (const local of [false, true]) {
      const waiting = look('error', { e: 'fault', again: 'later', local }).text
      expect(waiting).toMatch(auto)
      expect(waiting).toMatch(here)
      expect(look('error', { e: 'fault', again: 'later', trying: true, local }).text).toMatch(here)
      expect(look('error', { e: 'fault', local }).text).not.toMatch(auto)
    }
    // A version: the draft is on the server.
    expect(look('error', { e: 'fault', again: 'later', draftSafe: true }).text).toMatch(/服务器|on the server/)
  })

  it('says of what a newer app made that an update helps, and not that it is sent again', async () => {
    const { look, t } = await load(lang)
    for (const more of [{}, { local: true }, { device: true }, { draftSafe: true }]) {
      const { text } = look('error', { e: 'newer', ...more })
      expect(text).toContain('x') // the sentence of the code
      expect(text).not.toMatch(/重试|再次|again/i)
      expect(text).not.toContain(t.editor.save.failed)
    }
  })

  it('says when, and never a time still to come', async () => {
    const { t } = await load(lang)
    const { saveLook } = await import('./saveLook')
    const at = (ms: number) =>
      saveLook({
        snapshot: { state: 'saved' },
        draftSafe: true,
        kept: true,
        local: false,
        savedAt: new Date(NOW + ms).toISOString(),
        now: NOW,
      }).text
    expect(at(0)).toContain(t.time.justNow)
    expect(at(3_600_000)).toContain(t.time.justNow)
    expect(at(-3_600_000)).not.toContain(t.time.justNow)
  })

  it.each(['fault', 'gateway'] as const)(
    'says of %s that the text is kept and when it goes again, not offline',
    async (e) => {
      const { look, t } = await load(lang)
      for (const local of [false, true]) {
        const l = look('error', { e, local })
        expect(l.text).toBe(local ? t.local.save.faultKept : t.editor.save.faultKept)
        expect(l.text).not.toMatch(/离线|offline/i)
        // Nothing sends it by itself (editor/saveController): the next typing does, or the button.
        expect(l.text).not.toMatch(/自动|by itself|automatically/i)
        expect(l.text).toMatch(lang === 'zh-CN' ? /继续输入.*重试/ : /type.*Try again/)
      }
      // With all of it on the server already, it is the version that could not be saved.
      expect(look('error', { e, draftSafe: true }).text).toBe(t.editor.save.failedDrafted)
    },
  )

  it('adds what the error itself says', async () => {
    const { look } = await load(lang)
    expect(look('error', { e: 'other' }).text).toContain('boom')
    expect(look('error', { e: 'big' }).text).toContain('2 KB')
  })
})

describe('text that this device could not keep', () => {
  it.each(['zh-CN', 'en-US'] as const)('is said to be on the open page alone, after a failure (%s)', async (lang) => {
    const { look, t } = await load(lang)
    const l = look('error', { kept: false, e: 'offline' })
    expect([l.icon, l.tone]).toEqual(['triangle-alert', 'destructive'])
    expect(l.text).toContain(t.editor.save.notKept)
    expect(l.text).toContain(t.editor.save.notKeptHint)
    expect(l.action).toBe('retry')
  })

  // A full or blocked storage with a server that answers: each burst of typing is no alarm.
  it.each(['zh-CN', 'en-US'] as const)('is only being saved while it is on its way (%s)', async (lang) => {
    const { look, t } = await load(lang)
    for (const state of ['dirty', 'storing'] as const) {
      const l = look(state, { kept: false })
      expect([l.icon, l.tone, l.text]).toEqual(['cloud-upload', 'muted', t.editor.save.sendingUnkept])
      expect(l.text).not.toMatch(/设备|device/)
    }
  })

  it('changes nothing while the server has all of it', async () => {
    const { look, t } = await load('en-US')
    expect(look('saved', { kept: false, draftSafe: true }).text).not.toContain(t.editor.save.notKept)
  })
})

describe('a header that cannot be read', () => {
  it.each(['zh-CN', 'en-US'] as const)('is a state not saved, never a tick (%s)', async (lang) => {
    const { look, t } = await load(lang)
    for (const state of ['saved', 'drafted', 'dirty', 'storing', 'committing'] as const)
      for (const local of [false, true]) {
        const l = look(state, { draftSafe: true, local, headerBroken: true })
        expect([l.icon, l.tone]).toEqual([local ? 'triangle-alert' : 'cloud-alert', 'warning'])
        expect(l.text).toBe(t.editor.save.headerBroken)
      }
    // A failure says more.
    expect(look('error', { e: 'offline', headerBroken: true }).icon).toBe('cloud-off')
  })
})

describe('the name of the state, which does not age', () => {
  it.each(['zh-CN', 'en-US'] as const)('has no time in it (%s)', async (lang) => {
    const { look, t } = await load(lang)
    for (const state of ['saved', 'drafted'] as const) {
      const l = look(state, { draftSafe: true })
      expect(l.name).toBeDefined()
      expect(l.name).not.toContain(t.time.justNow)
    }
    expect(look('dirty').name).toBeUndefined()
  })
})

describe('a device with no room left', () => {
  it.each(['en-US', 'zh-CN'] as const)('says so, and that the text is in the open page (%s)', async (lang) => {
    const { look, t } = await load(lang)
    const s = t.editor.save
    expect(look('error', { e: 'full' })).toMatchObject({ text: s.deviceFull, tone: 'warning', action: 'retry' })
    expect(look('error', { e: 'full', kept: false })).toMatchObject({ text: s.deviceFull, tone: 'destructive' })
    expect(look('error', { e: 'full', local: true }).text).toBe(s.deviceFull)
    expect(look('error', { e: 'full', draftSafe: true }).text).toBe(s.deviceFullDrafted)
  })
})

// In an app, of a page its engine has: what does not answer is the app itself.
describe('a page of a space kept on the device', () => {
  const FAILS: Parameters<Look>[] = [
    ['dirty'],
    ['committing', { draftSafe: true }],
    ...(['offline', 'fault', 'other'] as const).flatMap((e): Parameters<Look>[] => [
      ['error', { e }],
      ['error', { e, draftSafe: true }],
      ['error', { e, again: 'later' }],
      ['error', { e, again: 'later', draftSafe: true }],
      ['error', { e, again: 'offline' }],
      ['error', { e, again: 'offline', draftSafe: true }],
      ['error', { e, again: 'later', trying: true, draftSafe: true }],
    ]),
  ]
  it.each(['zh-CN', 'en-US'] as const)(
    'speaks of no server and no connection, and shows no cloud (%s)',
    async (lang) => {
      const { look } = await load(lang)
      for (const away of [false, true])
        for (const [state, more] of FAILS) {
          const { text, icon } = look(state, { ...more, device: true, away })
          expect(text).not.toMatch(/server|offline|connection|服务器|离线|连接/i)
          expect(icon).not.toMatch(/^cloud/)
        }
    },
  )
})

// Somebody with only a link or one page is told neither which quota is full nor any number (docs/api.md).
describe.each([
  ['zh-CN', '此空间已满，暂时无法保存。', '你的内容已保留在此设备上。'],
  ['en-US', 'This space is full, so changes can’t be saved for now.', ' Your text is kept on this device.'],
] as const)('a full space to somebody from outside (%s)', (lang, full, here) => {
  it('is said as that, with the text kept only where it is', async () => {
    await load(lang)
    const { saveLook } = await import('./saveLook')
    const { apiErrorText } = await import('@/i18n/apiErrors')
    const { ApiError } = await import('@/api/client')
    expect(apiErrorText('quota_exceeded', {})).toBe(full)
    expect(apiErrorText('space_full', {}, 'this space has no more room for files')).toBe(full)
    expect(apiErrorText('space_full', {}, 'over the limit of 5 bytes')).not.toBe(full)
    const error = new ApiError(507, 'quota_exceeded', full, undefined, undefined, undefined, undefined, {
      error: 'quota_exceeded',
    })
    const look = (kept: boolean) =>
      saveLook({ snapshot: { state: 'error', error }, draftSafe: true, kept, savedAt: '', local: false }).text
    expect(look(true)).toBe(full + here)
    expect(look(false)).toBe(full)
  })
})
