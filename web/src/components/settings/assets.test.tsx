// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { Route, Routes } from 'react-router'
import { keys } from '@/api/hooks'
import { sceneOfMove } from '@/api/fixtures/data/moves'
import { githubProvider } from '@/api/fixtures/data/connections'
import { adminOf } from '@/api/fixtures/data/scenes'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { apiErrorText } from '@/i18n/apiErrors'
import { tm } from '@/i18n/moves'
import { ts } from '@/i18n/storage'
import { scrollFadeDownClass } from '@/components/ui/scroll-fade'
import { tg } from '@/i18n/github'
import { tor } from '@/i18n/ownRepo'
import { momentText } from '@/lib/time'
import { formatBytes } from '@/lib/bytes'
import { repositoryOn } from './AssetsRepositoryFields'
import SettingsRoute from './SettingsRoute'

// The attachment repository in a space's sync settings, against the fixture server.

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
// The dialog that the row of the attachments opens, and the settings under it.
const panel = () => document.querySelector<HTMLElement>('[data-slot="assets-dialog"]')
const row = () => document.querySelector<HTMLElement>('[data-slot="assets-row"]')
const text = () => panel()?.textContent ?? ''
const button = (label: string) =>
  [...panel()!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)

type Scene = {
  bytes?: number | null
  assets?: 'space' | 'repository'
  bucket?: boolean
  // The attachment repository it already has.
  repository?: string
  // The platform an attachment repository has to be on, with a last day; and how the person's GitHub stands.
  required?: string
  github?: 'connected' | 'app'
}
async function open(follow: boolean, scene: Scene = {}) {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (server) => {
      const req = adminOf(server)
      const space = (req('POST', '/api/spaces', { name: 'Wiki' }).body as { id: string }).id
      localStorage.setItem('pb.space', space)
      if (scene.bytes !== undefined || scene.assets || scene.bucket) {
        server.data.spaces.find((x) => x.info.id === space)!.info.storage = {
          cache: 'full',
          assets: scene.assets ?? 'space',
          remote: null,
          ...(scene.bytes === undefined ? {} : { bytes: scene.bytes }),
        }
        server.reply('GET', '/api/settings', {
          features: server.data.features,
          settings: [
            {
              key: 'storage.assets',
              effective: 'space',
              allowed: scene.bucket ? ['space', 'repository', 'bucket'] : ['space', 'repository'],
              locked: false,
            },
          ],
        })
      }
      if (follow)
        req('PUT', `/api/spaces/${space}/remote`, {
          url: 'https://github.com/kazuhahub/wiki.git',
          credential: { type: 'token', token: 'x' },
        })
      if (scene.repository)
        req('PUT', `/api/spaces/${space}/remote/assets`, {
          url: scene.repository,
          credential: { type: 'token', token: 'x' },
        })
      if (scene.github) githubProvider(server.data, scene.github)
      if (scene.required) {
        server.data.area.own.spaces[space] = { assetsDeadline: '2099-01-29T00:00:00Z' }
        server.data.admin.settings.find((x) => x.key === 'storage.remotes.require')!.site.value = scene.required
      }
      return ['/settings/sync']
    },
  })
  await settle(() => row() !== null, 'the row of the attachments')
  await click(row()!.querySelector('button'))
  await settle(() => panel() !== null, 'its dialog')
}

describe('the attachment repository in the sync settings', () => {
  it('is offered only to a space that follows a remote', async () => {
    await open(false)
    expect(row()!.textContent).toContain(ts.assets.where.space)
    expect(text()).toBe(ts.assets.onServer)
    expect(panel()!.querySelector('input')).toBeNull()
  })

  it('connects one, moves the attachments with progress, and cannot be taken away after', async () => {
    await open(true)
    const field = () =>
      [...panel()!.querySelectorAll<HTMLInputElement>('input')].find((i) => i.placeholder.includes('-assets.git'))
    await settle(() => field() !== undefined, 'the attachment section')
    const url = field()!
    await type(url, 'https://github.com/kazuhahub/wiki-assets.git')
    await click(button(ts.assets.connect))
    await settle(() => m!.requests.some((r) => r.method === 'PUT' && r.url.endsWith('/remote/assets')), 'the PUT')
    expect(
      JSON.parse(m!.requests.find((r) => r.method === 'PUT' && r.url.endsWith('/remote/assets'))!.body!),
    ).toMatchObject({ url: 'https://github.com/kazuhahub/wiki-assets.git', credential: { type: 'token' } })
    await settle(() => text().includes(ts.assets.state.ok), 'the connected repository')
    await click(button(ts.assets.moveStart))
    await settle(
      () => m!.requests.some((r) => r.method === 'POST' && r.url.endsWith('/remote/assets/move')),
      'the move request',
    )
    await settle(() => panel()!.querySelector('[data-slot="assets-progress"]') !== null, 'the progress')
    // On the page too, once the dialog is closed.
    expect(row()!.textContent).toContain(ts.assets.moving)
    expect(row()!.querySelector('[role="progressbar"]')).not.toBeNull()
    // The server finishes the move; the page reads it again.
    const space = localStorage.getItem('pb.space')!
    const assets = m!.fx.data.area.remotes[space].assets!
    assets.move = { direction: 'in', state: 'done', files: 1, filesDone: 1, bytes: 3, bytesDone: 3, error: '' }
    await m!.qc.invalidateQueries()
    await settle(() => button(ts.assets.moveBackStart) !== undefined, 'the move to end', 400)
    expect(row()!.textContent).toContain(ts.assets.where.repository)
    expect(button(ts.assets.disconnect)).toBeUndefined()
  })

  it('moves the attachments back after confirming, with progress, and lets the repository go after', async () => {
    await open(true)
    const space = localStorage.getItem('pb.space')!
    const field = () =>
      [...panel()!.querySelectorAll<HTMLInputElement>('input')].find((i) => i.placeholder.includes('-assets.git'))
    await settle(() => field() !== undefined, 'the attachment section')
    await type(field()!, 'https://github.com/kazuhahub/wiki-assets.git')
    await click(button(ts.assets.connect))
    await settle(() => text().includes(ts.assets.state.ok), 'the connected repository')
    // Nothing to move back before the attachments went there.
    expect(button(ts.assets.moveBackStart)).toBeUndefined()
    m!.fx.data.area.remotes[space].assets!.move = {
      direction: 'in',
      state: 'done',
      files: 1,
      filesDone: 1,
      bytes: 3,
      bytesDone: 3,
      error: '',
    }
    await m!.qc.invalidateQueries()
    await settle(() => button(ts.assets.moveBackStart) !== undefined, 'the move back button')
    expect(button(ts.assets.disconnect)).toBeUndefined()
    await click(button(ts.assets.moveBackStart))
    // Asked first: nothing is sent until it is confirmed.
    await settle(() => document.body.textContent!.includes(ts.assets.moveBackTitle), 'the confirmation')
    expect(m!.requests.some((r) => r.url.endsWith('/remote/assets/move-back'))).toBe(false)
    const confirm = [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find(
      (b) => b.textContent?.trim() === ts.assets.moveBackStart,
    )!
    await click(confirm)
    await settle(
      () => m!.requests.some((r) => r.method === 'POST' && r.url.endsWith('/remote/assets/move-back')),
      'the move back request',
    )
    await settle(() => panel()!.querySelector('[data-slot="assets-progress"]') !== null, 'the progress')
    expect(text()).toContain(ts.assets.statesBack.copying)
    m!.fx.data.area.remotes[space].assets!.move = {
      direction: 'back',
      state: 'done',
      files: 1,
      filesDone: 1,
      bytes: 3,
      bytesDone: 3,
      error: '',
    }
    await m!.qc.invalidateQueries()
    await settle(() => text().includes(ts.assets.moveBackDone), 'the move back to end', 400)
    expect(button(ts.assets.disconnect)).toBeDefined()
    expect(button(ts.assets.moveBackStart)).toBeUndefined()
  })
})

describe('a move of the attachments that failed', () => {
  it.each(['attachments_differ', 'forbidden', undefined] as const)('says why by its code: %s', async (code) => {
    await open(true)
    const space = localStorage.getItem('pb.space')!
    m!.fx.call('PUT', `/api/spaces/${space}/remote/assets`, {
      url: 'https://github.com/kazuhahub/wiki-assets.git',
      credential: { type: 'token', token: 'x' },
    })
    m!.fx.data.area.remotes[space].assets!.move = {
      direction: 'in',
      state: 'failed',
      files: 2,
      filesDone: 1,
      bytes: 3,
      bytesDone: 1,
      error: 'raw text',
      code,
    }
    await m!.qc.invalidateQueries()
    await settle(() => text().includes(ts.assets.states.failed), 'the failure')
    expect(row()!.textContent).toContain(ts.assets.states.failed)
    expect(text()).toContain(tm.failures[code ?? 'internal'])
    // Only the sentence that names the file is shown as the server wrote it.
    expect(text().includes('raw text')).toBe(code === 'attachments_differ')
  })
})

describe('an attachment action refused for a move of the space begun elsewhere', () => {
  it.each(['move', 'move-back', 'disconnect', 'connect'])('shows that move: %s', async (what) => {
    await open(true)
    const space = localStorage.getItem('pb.space')!
    const path = '/api/spaces/:space/remote/assets'
    if (what !== 'connect') {
      m!.fx.call('PUT', `/api/spaces/${space}/remote/assets`, {
        url: 'https://github.com/kazuhahub/wiki-assets.git',
        credential: { type: 'token', token: 'x' },
      })
      if (what === 'move-back')
        m!.fx.data.area.remotes[space].assets!.move = {
          direction: 'in',
          state: 'done',
          files: 1,
          filesDone: 1,
          bytes: 3,
          bytesDone: 3,
          error: '',
        }
      await m!.qc.invalidateQueries()
    }
    const label = {
      move: ts.assets.moveStart,
      'move-back': ts.assets.moveBackStart,
      disconnect: ts.assets.disconnect,
      connect: ts.assets.connect,
    }[what]!
    const field = () => panel()!.querySelector<HTMLInputElement>('input[placeholder*="-assets.git"]')
    if (what === 'connect') {
      await settle(() => field() !== null, 'the attachment section')
      await type(field()!, 'https://github.com/kazuhahub/wiki-assets.git')
    }
    await settle(() => button(label) !== undefined, 'the action')
    sceneOfMove(m!.fx.data, space, 'uploading', Date.now())
    const [method, to] =
      what === 'connect' ? ['PUT', path] : what === 'disconnect' ? ['DELETE', path] : ['POST', `${path}/${what}`]
    m!.fx.fail(method, to, 409, { code: 'busy', message: 'x' })
    await click(button(label))
    const yes = () => document.querySelector<HTMLButtonElement>('[role="alertdialog"] button:last-of-type')
    if (what === 'move-back' || what === 'disconnect') {
      await settle(() => yes() !== null, 'the question')
      await click([...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].at(-1))
    }
    await settle(() => document.querySelector('[data-slot="move-progress"]') !== null, 'the move')
    expect(button(label)!.matches(':disabled')).toBe(true)
  })
})

describe('a move of the attachments that has to wait', () => {
  const at = '2026-12-24T08:00:00Z'
  const cooling = (path: string) =>
    m!.fx.fail('POST', path, 409, { code: 'move_cooldown', message: 'x', retryAt: at }, { times: 5 })
  const said = () => document.body.textContent ?? ''

  it('says so of the attachments, not of the space: into the repository and back', async () => {
    await open(true)
    const space = localStorage.getItem('pb.space')!
    m!.fx.call('PUT', `/api/spaces/${space}/remote/assets`, {
      url: 'https://github.com/kazuhahub/wiki-assets.git',
      credential: { type: 'token', token: 'x' },
    })
    await m!.qc.invalidateQueries()
    await settle(() => button(ts.assets.moveStart) !== undefined, 'the way in')
    cooling('/api/spaces/:space/remote/assets/move')
    await click(button(ts.assets.moveStart))
    await settle(() => said().includes(ts.assets.cooldown(momentText(at))), 'the wait')
    expect(said()).not.toContain(apiErrorText('move_cooldown', { when: momentText(at) }))
    const assets = m!.fx.data.area.remotes[space].assets!
    assets.move = { direction: 'in', state: 'done', files: 1, filesDone: 1, bytes: 3, bytesDone: 3, error: '' }
    await m!.qc.invalidateQueries()
    await settle(() => button(ts.assets.moveBackStart) !== undefined, 'the way back')
    cooling('/api/spaces/:space/remote/assets/move-back')
    await click(button(ts.assets.moveBackStart))
    const yes = () =>
      [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find(
        (b) => b.textContent === ts.assets.moveBackStart,
      )
    await settle(() => yes() !== undefined, 'the question')
    await click(yes())
    await settle(() => said().split(ts.assets.cooldown(momentText(at))).length === 3, 'the refusal')
    expect(said()).not.toContain(apiErrorText('move_cooldown', { when: momentText(at) }))
  })
})

describe('the reminder that a large space keeps its attachments on the server', () => {
  const MB = 1024 * 1024
  const notice = () => panel()?.querySelector<HTMLElement>('[data-slot="assets-large"]') ?? null
  const ready = () => settle(() => panel()!.querySelector('input[placeholder*="-assets.git"]') !== null, 'the section')

  it('shows the space’s size and points at the repository or the bucket, whichever the settings allow', async () => {
    await open(true, { bytes: 800 * MB, bucket: true })
    await ready()
    await settle(() => notice() !== null, 'the notice')
    expect(notice()!.textContent).toContain(ts.assets.large.body('800 MB'))
    expect(notice()!.textContent).toContain(ts.assets.large.toEither)
    // The way out is in the same section, under the notice.
    expect(button(ts.assets.bucket.moveStart)).toBeDefined()
  })

  it('names only the attachment repository when the bucket is not allowed', async () => {
    await open(true, { bytes: 800 * MB })
    await ready()
    await settle(() => notice() !== null, 'the notice')
    expect(notice()!.textContent).toContain(ts.assets.large.toConnect)
    expect(button(ts.assets.bucket.moveStart)).toBeUndefined()
  })

  it('is shown from 500 MB and not below it', async () => {
    await open(true, { bytes: 500 * MB - 1 })
    await ready()
    expect(notice()).toBeNull()
    await m!.unmount()
    await open(true, { bytes: 500 * MB })
    await ready()
    await settle(() => notice() !== null, 'the notice at the threshold')
  })

  it('is not shown without a size (not measured, or not a manager), or for attachments held elsewhere', async () => {
    await open(true, { bytes: null })
    await ready()
    expect(notice()).toBeNull()
    await m!.unmount()
    await open(true, { assets: 'space' })
    await ready()
    expect(notice()).toBeNull()
    await m!.unmount()
    await open(true, { bytes: 900 * MB, assets: 'repository' })
    await ready()
    expect(notice()).toBeNull()
  })

  it('is not shown for a space with no remote', async () => {
    await open(false, { bytes: 900 * MB })
    expect(notice()).toBeNull()
  })
})

describe('another attachment repository', () => {
  const sent = () =>
    m!.requests.filter((r) => r.method === 'PUT' && r.url.endsWith('/remote/assets')).map((r) => JSON.parse(r.body!))
  const inBody = (label: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('button')].findLast((b) => b.textContent?.trim() === label)!
  async function change(to: string) {
    await click(button(tor.assets.another)!)
    const form = panel()!.querySelector('[data-slot="assets-another"] form')!
    await type(form.querySelector('input')!, to)
    await click(button(tor.assets.change)!)
  }

  // The server ends the move across; the page reads the repository again by itself (only that, as its poll does).
  const ends = async (state: 'done' | 'failed' = 'done') => {
    const space = localStorage.getItem('pb.space')!
    const move = m!.fx.data.area.remotes[space].assets!.move!
    m!.fx.data.area.remotes[space].assets!.move = {
      ...move,
      state,
      ...(state === 'failed' ? { code: 'internal', error: 'raw words' } : {}),
    }
    await m!.qc.invalidateQueries({ queryKey: keys.assetsRemote(space) })
  }
  const missing = () => panel()!.querySelector('[data-slot="assets-missing"]')
  const asked = () => document.querySelector('[role="alertdialog"]')
  const old = (name: string) => `https://github.com/kazuhahub/${name}.git`

  it('asks before going on without the files the old one cannot give, then lists them when the move ends', async () => {
    await open(true, { repository: old('gone-assets') })
    await settle(() => !!button(tor.assets.another), 'the offer')
    await change(old('new-assets'))
    await settle(() => asked() !== null, 'the question')
    expect(asked()!.textContent).toContain(tor.assets.againBody(1, formatBytes(2 * 1024 * 1024)))
    expect(sent().map((b) => b.startAgain)).toEqual([undefined])
    await click(inBody(tor.assets.again))
    // A job: the progress of it, and nothing of moving files that were never here.
    await settle(() => panel()!.querySelector('[data-slot="assets-progress"]') !== null, 'the move')
    expect(sent().map((b) => b.startAgain)).toEqual([undefined, true])
    expect(text()).toContain(tor.assets.changingTitle)
    expect(text()).not.toContain(ts.assets.move)
    expect(missing()).toBeNull()
    await ends()
    await settle(() => missing() !== null, 'the list of missing files')
    expect(missing()!.textContent).toContain('scan-0f3a92c1.pdf')

    await click(button(tor.assets.takeOff)!)
    await settle(() => asked() !== null, 'the confirmation')
    expect(asked()!.textContent).toContain(tor.assets.takeOffBody)
    await click(inBody(tor.assets.takeOffConfirm))
    await settle(() => missing() === null, 'the list gone')
    expect(m!.requests.some((r) => r.method === 'DELETE' && r.url.endsWith('/assets/missing'))).toBe(true)
  })

  it('says why a new repository with files is refused, and does not send again by itself', async () => {
    await open(true, { repository: old('gone-assets') })
    await settle(() => !!button(tor.assets.another), 'the offer')
    await change(old('full-assets'))
    await settle(() => asked() !== null, 'the question')
    await click(inBody(tor.assets.again))
    await settle(() => text().includes(tor.assets.notEmpty), 'the reason')
    await act(async () => void (await new Promise((r) => setTimeout(r, 100))))
    expect(sent().map((b) => b.startAgain)).toEqual([undefined, true])
    expect(asked()).toBeNull()
  })

  it('sends it plainly once when the old one can be read after all', async () => {
    await open(true, { repository: old('gone-assets') })
    const space = localStorage.getItem('pb.space')!
    await settle(() => !!button(tor.assets.another), 'the offer')
    await change(old('new-assets'))
    await settle(() => asked() !== null, 'the question')
    m!.fx.data.area.remotes[space].assets!.url = old('back-assets')
    await click(inBody(tor.assets.again))
    await settle(() => panel()!.querySelector('[data-slot="assets-progress"]') !== null, 'the move')
    expect(sent().map((b) => b.startAgain)).toEqual([undefined, true, undefined])
  })

  it('tells what happened to a move that stopped, and tries the same again, plainly', async () => {
    await open(true, { repository: old('old-assets') })
    await settle(() => !!button(tor.assets.another), 'the offer')
    await change(old('new-assets'))
    await settle(() => panel()!.querySelector('[data-slot="assets-progress"]') !== null, 'the move')
    await ends('failed')
    await settle(() => !!button(tor.move.retry), 'the retry')
    expect(text()).toContain(tor.assets.stopped)
    expect(text()).toContain(tm.failures.internal)
    expect(text()).not.toContain(ts.assets.move)
    await click(button(tor.move.retry))
    await settle(() => sent().length === 2, 'the second try')
    expect(sent()[1]).toMatchObject({ url: old('new-assets') })
    expect(sent()[1].startAgain).toBeUndefined()
  })

  it('shows the missing files also when no attachment repository is connected', async () => {
    await open(true)
    const space = localStorage.getItem('pb.space')!
    m!.fx.data.area.remotes[space].missing = [{ path: 'assets/6JHSN35C73/scan-0f3a92c1.pdf', bytes: 3 }]
    await m!.qc.invalidateQueries()
    await settle(() => missing() !== null, 'the list of missing files')
    const box = missing()!.querySelector('ul')!
    expect(box.className).toContain(scrollFadeDownClass)
    expect(missing()!.querySelector('[class*="divide-"]')).toBeNull()
  })

  it('asks in other words when the server has a copy of every file', async () => {
    await open(true, { repository: old('gone-copied') })
    await settle(() => !!button(tor.assets.another), 'the offer')
    await change(old('new-assets'))
    await settle(() => asked() !== null, 'the question')
    expect(asked()!.textContent).toContain(tor.assets.againNoneTitle)
    expect(asked()!.textContent).toContain(tor.assets.againNone)
    expect(asked()!.textContent).not.toContain(tor.assets.againKeeps)
    expect(sent().map((b) => b.startAgain)).toEqual([undefined])
  })

  it('says that another repository is at the old address, and never that the server has every file', async () => {
    for (const [name, count, size] of [
      ['remade-assets', 1, formatBytes(2 * 1024 * 1024)],
      ['remade-copied', 0, formatBytes(0)],
    ] as const) {
      await open(true, { repository: old(name) })
      await settle(() => !!button(tor.assets.another), 'the offer')
      await change(old('new-assets'))
      await settle(() => asked() !== null, 'the question')
      expect(asked()!.textContent).toContain(tor.assets.againReplaced(count, size))
      expect(asked()!.textContent).not.toContain(tor.assets.againNone)
      expect(sent().map((b) => b.startAgain)).toEqual([undefined])
      await click(inBody(tor.assets.again))
      await settle(() => panel()!.querySelector('[data-slot="assets-progress"]') !== null, 'the move')
      expect(sent().map((b) => b.startAgain)).toEqual([undefined, true])
      await m!.unmount()
    }
  })

  it('shows the server sentence for a conflict it has no words of its own for', async () => {
    await open(true, { repository: old('old-assets') })
    await settle(() => !!button(tor.assets.another), 'the offer')
    m!.fx.fail(
      'PUT',
      '/api/spaces/:space/remote/assets',
      409,
      { code: 'conflict', message: 'Something else stands.' },
      { times: 1 },
    )
    await change(old('new-assets'))
    await settle(() => text().includes('Something else stands.'), 'the sentence')
    expect(text()).not.toContain(apiErrorText('conflict', {}))
  })

  it('offers no other repository to a space made at a storage target', async () => {
    await open(true, { repository: old('old-assets') })
    const space = localStorage.getItem('pb.space')!
    await settle(() => !!button(tor.assets.another), 'the offer')
    m!.fx.data.area.remotes[space].remote!.credential = {
      type: 'connection',
      provider: 'github',
      via: 'tenant',
      target: '01FTARGET0',
      installationId: 1,
      account: 'acme',
      repoId: 1,
    }
    await m!.qc.invalidateQueries()
    await settle(() => !button(tor.assets.another), 'the offer gone')
    const put = { url: old('new-assets'), credential: { type: 'token' } }
    expect(m!.fx.call('PUT', `/api/spaces/${space}/remote/assets`, put).status).toBe(409)
  })

  it('does not say a move began when the same repository is connected again', async () => {
    const said = vi.spyOn(toast, 'success')
    await open(true, { repository: old('wiki-assets') })
    const space = localStorage.getItem('pb.space')!
    await settle(() => !!button(tor.assets.another), 'the offer')
    m!.fx.data.area.remotes[space].assets!.move = {
      direction: 'across',
      state: 'done',
      files: 1,
      filesDone: 1,
      bytes: 3,
      bytesDone: 3,
      error: '',
    }
    await change(old('wiki-assets'))
    await settle(() => said.mock.calls.length > 0, 'what is said')
    expect(said.mock.calls.map((c) => c[0])).toEqual([tor.assets.saved])
    said.mockRestore()
  })

  it('reads the missing files again after a move that stopped and after a refusal', async () => {
    const reads = () => m!.requests.filter((r) => r.method === 'GET' && r.url.includes('/assets/missing')).length
    await open(true, { repository: old('old-assets') })
    await settle(() => !!button(tor.assets.another), 'the offer')
    m!.fx.fail('PUT', '/api/spaces/:space/remote/assets', 409, { code: 'conflict', message: 'no' }, { times: 1 })
    await settle(() => reads() > 0, 'the first read')
    let before = reads()
    await change(old('new-assets'))
    await settle(() => reads() > before, 'read after the refusal')
    await click(button(tor.assets.change)!)
    await settle(() => panel()!.querySelector('[data-slot="assets-progress"]') !== null, 'the move')
    before = reads()
    await ends('failed')
    await settle(() => reads() > before, 'read after the failure')
  })

  it('says which files the platform would not take, and changes nothing', async () => {
    await open(true, { repository: 'https://github.com/kazuhahub/old-assets.git' })
    await settle(() => !!button(tor.assets.another), 'the offer')
    await change('https://github.com/kazuhahub/large-assets.git')
    await settle(() => text().includes('film-cb1ad211.mp4'), 'the files')
    const files = [...panel()!.querySelectorAll('ul')].find((u) => u.textContent!.includes('film-cb1ad211.mp4'))!
    expect(files.className).toContain(scrollFadeDownClass)
    expect(text()).toContain(tor.assets.changeFailed)
    expect(document.querySelector('[role="alertdialog"]')).toBeNull()
  })
})

describe('a repository through an account', () => {
  const sent = () =>
    m!.requests.filter((r) => r.method === 'PUT' && r.url.endsWith('/remote/assets')).map((r) => JSON.parse(r.body!))
  const fields = () => panel()!.querySelector('[data-slot="assets-repository"]')
  const repository = () => fields()?.querySelector<HTMLInputElement>('input[placeholder="owner/notes-assets"]')
  const ways = () => [...(fields()?.querySelectorAll('[role="radio"]') ?? [])].map((x) => x.textContent)
  const through = (owner: string, name: string) => ({ sync: { provider: 'github', owner, name, create: false } })

  it('is one of two ways where any repository counts', async () => {
    await open(true, { github: 'connected' })
    await settle(() => !!repository(), 'the field')
    expect(ways()).toEqual([tor.assets.byAccount, tor.assets.byAddress])
    await type(repository()!, 'https://gitlab.com/kazuhahub/wiki-assets')
    expect(text()).toContain(tor.assets.wrongRepository('GitHub'))
    expect(button(ts.assets.connect)!.disabled).toBe(true)
    await type(repository()!, 'https://github.com/kazuhahub/wiki-assets.git')
    await click(button(ts.assets.connect)!)
    await settle(() => sent().length === 1, 'the PUT')
    expect(sent()).toEqual([through('kazuhahub', 'wiki-assets')])
  })

  it('is the only way where a platform is asked for, chosen from the list', async () => {
    await open(true, { github: 'connected', required: 'github' })
    await settle(() => !!repository(), 'the field')
    expect(ways()).toEqual([])
    expect(panel()!.querySelector('input[type="password"]')).toBeNull()
    expect(text()).toContain(tor.assets.onlyOn('GitHub'))
    await click(button(tg.sync.showPicker)!)
    await settle(() => text().includes('journal') || text().includes('kazuhahub/'), 'the list')
    await click([...fields()!.querySelectorAll('button')].find((b) => b.textContent?.includes('tang-gh/journal'))!)
    expect(repository()!.value).toBe('tang-gh/journal')
    await click(button(ts.assets.connect)!)
    await settle(() => sent().length === 1, 'the PUT')
    expect(sent()).toEqual([through('tang-gh', 'journal')])
  })

  it('keeps the repository a space has on that platform, and says that no file moves', async () => {
    await open(true, {
      github: 'connected',
      required: 'github',
      repository: 'https://github.com/kazuhahub/wiki-assets.git',
    })
    await settle(() => !!button(tor.assets.another), 'the offer')
    await click(button(tor.assets.another)!)
    await settle(() => !!repository(), 'the field')
    expect(repository()!.value).toBe('kazuhahub/wiki-assets')
    expect(text()).toContain(tor.assets.sameRepository)
    await click(button(tor.assets.change)!)
    await settle(() => sent().length === 1, 'the PUT')
    expect(sent()).toEqual([through('kazuhahub', 'wiki-assets')])
  })

  it('asks for the account first when none is connected', async () => {
    await open(true, { github: 'app', required: 'github' })
    await settle(() => text().includes(tor.assets.needAccount('GitHub')), 'what is missing')
    expect(repository()).toBeFalsy()
    expect(fields()!.querySelector('a')!.getAttribute('href')).toBe('/settings/connections')
    expect(button(ts.assets.connect)!.disabled).toBe(true)
  })

  it('offers nothing else when the platform asked for is not there', async () => {
    await open(true, { required: 'gitlab-acme' })
    await settle(() => text().includes(tor.assets.noPlatform), 'that it is not there')
    expect(fields()!.querySelector('input')).toBeNull()
  })

  it('is not offered to a space kept at a storage target, which has its own', async () => {
    await open(true, { github: 'connected' })
    const space = localStorage.getItem('pb.space')!
    m!.fx.data.area.remotes[space].remote!.credential = {
      type: 'connection',
      provider: 'github',
      via: 'tenant',
      target: '01TARGET01',
      installationId: 5001,
      account: 'kazuhahub',
      repoId: 880_000_002,
    }
    await m!.qc.invalidateQueries()
    await settle(() => text().includes(tor.assets.atTarget), 'why')
    expect(panel()!.querySelector('input')).toBeNull()
    expect(button(ts.assets.connect)).toBeUndefined()
  })

  it('asks again where to, when what was sent before is not what the rule takes now', async () => {
    await open(true, { github: 'connected', repository: 'https://github.com/kazuhahub/old-assets.git' })
    await settle(() => !!button(tor.assets.another), 'the offer')
    await click(button(tor.assets.another)!)
    await settle(() => !!fields(), 'the fields')
    await click([...fields()!.querySelectorAll<HTMLElement>('[role="radio"]')][1]!)
    await type(fields()!.querySelector('input')!, 'https://github.com/kazuhahub/new-assets.git')
    await click(button(tor.assets.change)!)
    await settle(() => panel()!.querySelector('[data-slot="assets-progress"]') !== null, 'the move')
    const space = localStorage.getItem('pb.space')!
    const at = m!.fx.data.area.remotes[space].assets!
    at.move = { ...at.move!, state: 'failed', code: 'internal', error: 'raw words' }
    m!.fx.data.area.own.spaces[space] = { assetsDeadline: '2099-01-29T00:00:00Z' }
    m!.fx.data.admin.settings.find((x) => x.key === 'storage.remotes.require')!.site.value = 'github'
    await m!.qc.invalidateQueries()
    await settle(() => !!button(tor.move.retry), 'the retry')
    await click(button(tor.move.retry)!)
    await settle(() => !!repository(), 'the form')
    expect(sent()).toHaveLength(1)
  })

  it('keeps what was typed with its token when the dialog closes, and drops both when canceled', async () => {
    await open(true, { github: 'connected', repository: 'https://github.com/kazuhahub/wiki-assets.git' })
    const start = async () => {
      await settle(() => !!button(tor.assets.another), 'the offer')
      await click(button(tor.assets.another)!)
      await settle(() => !!fields(), 'the fields')
    }
    const typed = () => [...fields()!.querySelectorAll('input')].map((i) => i.value)
    await start()
    await click([...fields()!.querySelectorAll<HTMLElement>('[role="radio"]')][1]!)
    const [url, token] = fields()!.querySelectorAll('input')
    await type(url!, 'https://github.com/kazuhahub/next.git')
    await type(token!, 'secret')
    await click(document.querySelector('[data-slot="dialog-close"], [data-slot="drawer-close"]')!)
    await settle(() => panel() === null, 'closed')
    await click(row()!.querySelector('button')!)
    await start()
    expect(typed()).toEqual(['https://github.com/kazuhahub/next.git', 'secret'])
    await click(button(tor.assets.cancel)!)
    await start()
    expect(typed()).toEqual([''])
    await click([...fields()!.querySelectorAll<HTMLElement>('[role="radio"]')][1]!)
    expect(typed()).toEqual(['', ''])
  })
})

describe('repositoryOn', () => {
  it('takes the forms an address is written in, on that host alone', () => {
    const on = (typed: string, host = 'github.com') => {
      const r = repositoryOn(host, typed)
      return r && `${r.owner}/${r.name}`
    }
    for (const typed of [
      'a/b',
      'https://github.com/a/b.git',
      'git@github.com:a/b.git',
      'github.com/a/b',
      'https://github.com/a/b/',
    ])
      expect(on(typed), typed).toBe('a/b')
    expect(on('https://git.example.com:3000/a/b.git', 'git.example.com:3000')).toBe('a/b')
    expect(on('https://gitlab.com/a/group/b', 'gitlab.com')).toBe('a/group/b')
    for (const typed of ['', 'a', '../b', 'https://gitlab.com/a/b', 'a b/c']) expect(on(typed), typed).toBeNull()
  })
})
