// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { adminOf } from '@/api/fixtures/data/scenes'
import { t } from '@/i18n'
import { en } from '@/i18n/en-US'
import { zhCN } from '@/i18n/zh-CN'
import { tm } from '@/i18n/moves'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// The sync settings say how the server learns of changes made on the remote: told of each push, or polling, and why.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const routes = (
  <Routes>
    <Route path="/settings/:section?" element={<SettingsRoute />} />
    <Route path="*" element={<div>elsewhere</div>} />
  </Routes>
)
const line = () => document.querySelector<HTMLElement>('[data-slot="remote-updates"]')

async function open(url: string, credential: Record<string, unknown> = { type: 'token', token: 'x' }) {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (server) => {
      const req = adminOf(server)
      const space = (req('POST', '/api/spaces', { name: 'Wiki' }).body as { id: string }).id
      localStorage.setItem('pb.space', space)
      req('PUT', `/api/spaces/${space}/remote`, { url, credential })
      return ['/settings/sync']
    },
  })
  const manage = () => [...document.querySelectorAll('button')].find((b) => b.textContent === tm.card.manage)
  await settle(() => manage() !== undefined, 'the repository')
  await click(manage())
  await settle(() => line() !== null, 'the updates line')
}

describe('how the remote panel says the space learns of changes', () => {
  it('a space on the App is told of pushes, and shows when the last notice came', async () => {
    await open('https://github.com/kazuhahub/wiki.git', { type: 'connection', provider: 'github', via: 'app' })
    expect(line()!.dataset.mode).toBe('push')
    expect(line()!.textContent).toContain(t.remote.updatesPush('app'))
    expect(line()!.textContent).toContain(t.remote.lastDelivery)
  })

  it('a space with a hook of its own says so', async () => {
    await open('https://gitlab.example.test/team/wiki.git', {
      type: 'connection',
      provider: 'gitlab',
      via: 'user',
      user: { id: 'U1', username: 'kazuha' },
    })
    expect(line()!.textContent).toContain(t.remote.updatesPush('hook'))
  })

  it.each([
    ['https://github.com/kazuhahub/wiki.git', { type: 'token', token: 'x' }, 'plain_git'],
    ['https://github.com/kazuhahub/nopublic.git', { type: 'token', token: 'x' }, 'no_public_url'],
    [
      'https://github.com/kazuhahub/pushoff.git',
      { type: 'connection', provider: 'github', via: 'app' },
      'app_push_off',
    ],
    [
      'https://gitlab.example.test/team/nohook.git',
      { type: 'connection', provider: 'gitlab', via: 'user', user: { id: 'U1', username: 'k' } },
      'no_permission',
    ],
    [
      'https://gitlab.example.test/team/unconfirmed.git',
      { type: 'connection', provider: 'gitlab', via: 'user', user: { id: 'U1', username: 'k' } },
      'hook_unconfirmed',
    ],
    [
      'https://github.com/kazuha/own.git',
      { type: 'connection', provider: 'github', via: 'user', user: { id: 'U1', username: 'k' } },
      'app_not_installed',
    ],
    [
      'https://gitlab.example.test/team/silent.git',
      { type: 'connection', provider: 'gitlab', via: 'user', user: { id: 'U1', username: 'k' } },
      'hook_silent',
    ],
  ] as const)('a space that polls says why (%s)', async (url, credential, reason) => {
    await open(url, credential)
    expect(line()!.dataset.mode).toBe('poll')
    expect(line()!.textContent).toContain(t.remote.updatesPoll)
    expect(line()!.textContent).toContain(t.remote.pollReasons[reason])
  })

  it('has a line for every reason in both languages', () => {
    for (const d of [en, zhCN] as const) {
      expect(Object.keys(d.remote.pollReasons).sort()).toEqual([
        'app_not_installed',
        'app_push_off',
        'hook_silent',
        'hook_unconfirmed',
        'no_permission',
        'no_public_url',
        'plain_git',
      ])
      expect(d.remote.updatesPush('app')).not.toBe(d.remote.updatesPush('hook'))
    }
    expect(zhCN.remote.updates).not.toBe(en.remote.updates)
  })

  it('breaks long text instead of making the page scroll sideways', async () => {
    await open('https://github.com/kazuhahub/wiki.git')
    expect(line()!.className).toContain('break-words')
    expect(line()!.className).toContain('min-w-0')
  })
})
