// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ErrorCode } from '@/api/types'
import type { SaveState } from '@/editor/saveController'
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
    other: error(500, 'internal', 'boom'),
  }
  const look = (
    state: SaveState,
    more: { e?: keyof typeof errors; draftSafe?: boolean; kept?: boolean; local?: boolean } = {},
  ) =>
    saveLook({
      snapshot: { state, ...(more.e ? { error: errors[more.e] } : {}) },
      draftSafe: more.draftSafe ?? false,
      kept: more.kept ?? true,
      local: more.local ?? false,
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
  ['remote unavailable', ['error', { e: 'unavailable' }], 'cloud-off', 'triangle-alert', 'warning', 'retry'],
  ['signed out', ['error', { e: 'signedOut' }], 'cloud-alert', 'triangle-alert', 'destructive', 'retry'],
  ['over the quota', ['error', { e: 'quota' }], 'cloud-alert', 'triangle-alert', 'warning', undefined],
  ['file too large', ['error', { e: 'big' }], 'cloud-alert', 'triangle-alert', 'destructive', 'retry'],
  ['another failure', ['error', { e: 'other' }], 'cloud-alert', 'triangle-alert', 'destructive', 'retry'],
  ['conflict', ['conflict'], 'cloud-alert', 'triangle-alert', 'warning', 'resolve'],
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

  it('says saved only of what the server or the engine has', async () => {
    const { look } = await load(lang)
    const saved = lang === 'zh-CN' ? /已保存到|已保存在/ : /^(Draft )?[Ss]aved/
    expect(look('saved').text).toMatch(saved)
    for (const local of [false, true])
      for (const l of [look('dirty', { local }), look('storing', { local }), look('error', { e: 'offline', local })])
        expect(l.text).not.toMatch(saved)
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

  it('adds what the error itself says', async () => {
    const { look } = await load(lang)
    expect(look('error', { e: 'other' }).text).toContain('boom')
    expect(look('error', { e: 'big' }).text).toContain('2 KB')
  })
})

describe('text that this device could not keep', () => {
  it.each(['zh-CN', 'en-US'] as const)('is said to be on the open page alone (%s)', async (lang) => {
    const { look, t } = await load(lang)
    for (const state of ['dirty', 'storing', 'error'] as const) {
      const l = look(state, { kept: false, ...(state === 'error' ? { e: 'offline' as const } : {}) })
      expect([l.icon, l.tone]).toEqual(['triangle-alert', 'destructive'])
      expect(l.text).toContain(t.editor.save.notKept)
      expect(l.text).toContain(t.editor.save.notKeptHint)
      expect(l.action).toBe(state === 'error' ? 'retry' : undefined)
    }
  })

  it('changes nothing while the server has all of it', async () => {
    const { look, t } = await load('en-US')
    expect(look('saved', { kept: false, draftSafe: true }).text).not.toContain(t.editor.save.notKept)
  })
})
