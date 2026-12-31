// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { sceneOfConnect, type ConnectScene } from '@/api/fixtures/data/connect'
import { sceneOfMove, type MoveScene } from '@/api/fixtures/data/moves'
import { adminOf } from '@/api/fixtures/data/scenes'
import type { FixtureData } from '@/api/fixtures/data/model'
import { pollMs } from '@/api/manage'
import { forgetKept } from '@/lib/kept'
import { dayText } from '@/lib/dayText'
import { momentText } from '@/lib/time'
import { t } from '@/i18n'
import { tm } from '@/i18n/moves'
import { tgd } from '@/i18n/guide'
import { apiErrorText } from '@/i18n/apiErrors'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// Connecting a space to a repository and moving it, as the sync settings show them while the server carries them out as
// jobs (docs/api.md, `PUT /api/spaces/{space}/remote` and "When the mode changes").

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  forgetKept()
  pollMs.value = 20
})
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  pollMs.value = 1000
  vi.useRealTimers()
})

const routes = (
  <Routes>
    <Route path="/settings/:section?" element={<SettingsRoute />} />
    <Route path="*" element={<div>elsewhere</div>} />
  </Routes>
)
const text = () => document.body.textContent ?? ''
const slot = (s: string) => document.querySelector<HTMLElement>(`[data-slot="${s}"]`)
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)
const input = (label: string) => {
  const l = [...document.querySelectorAll('label')].find((x) => x.textContent?.trim().startsWith(label))
  return document.getElementById(l?.getAttribute('for') ?? '') as HTMLInputElement
}
const asked = (path: string, method = 'GET') =>
  m!.requests.filter((r) => r.method === method && r.url === `/api/spaces/${space}${path}`).length
const wait = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)))
let space = ''

async function open(scene?: (d: FixtureData, space: string) => void, tenant = false) {
  m = await mount(routes, {
    signIn: true,
    quietFocus: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        if (tenant) d.admin.storageEffective = { mode: 'tenant', target: 'tgt-acme', usable: true }
      },
    },
    entries: (server) => {
      space = (adminOf(server)('POST', '/api/spaces', { name: 'Wiki' }).body as { id: string }).id
      localStorage.setItem('pb.space', space)
      scene?.(server.data, space)
      return ['/settings/sync']
    },
  })
  await settle(() => text().includes(tm.card.title) && slot('storage-card') !== null, 'the sync settings')
}
// What the card is about: the place, a move, a connection, or a failure.
const kind = () => slot('storage-card')?.dataset.kind
const line = () => slot('storage-line')?.textContent
const reason = () => slot('failure-reason')?.textContent
const placeRow = (mode: string) => document.querySelector<HTMLElement>(`[data-place="${mode}"]`)
// The dialog with the places.
async function change() {
  await settle(() => button(tm.card.change) !== undefined, 'the way to change it')
  await click(button(tm.card.change))
  await settle(() => slot('change-places') !== null, 'the places')
}
// Moves the space to the organization's storage.
async function moveIt() {
  await change()
  await click(placeRow('tenant'))
  await settle(() => button(tm.change.start) !== undefined, 'the word before it')
  await click(button(tm.change.start))
}
// The dialog of the repository it follows.
async function manage() {
  await settle(() => button(tm.card.manage) !== undefined, 'the way to the repository')
  await click(button(tm.card.manage))
  await settle(() => slot('remote-details') !== null, 'the repository')
}
const connect = (scene: ConnectScene) => (d: FixtureData, id: string) => void sceneOfConnect(d, id, scene, Date.now())
const move = (scene: MoveScene) => (d: FixtureData, id: string) => void sceneOfMove(d, id, scene, Date.now())
const connectJob = () => m!.fx.data.admin.jobs.findLast((j) => j.kind === 'remote.connect')!
const moveJob = () => m!.fx.data.admin.jobs.findLast((j) => j.kind === 'storage.move')!

// What a page that a person comes back to is told.
const comeBack = () => act(async () => void window.dispatchEvent(new Event('visibilitychange')))
// The server handles these requests, and its answers never arrive.
function loseAnswers(method: string, path: string) {
  const real = globalThis.fetch
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (...args) => {
    const r = await real(...args)
    if ((args[1]?.method ?? 'GET') === method && String(args[0]).endsWith(path)) throw new TypeError('Failed to fetch')
    return r
  })
}
const REMOTE = {
  url: 'https://git.example.com/kazuha/old.git',
  branch: 'main',
  provider: 'git',
  credential: { type: 'token', username: '' },
  state: 'ok',
  error: '',
  errorCode: '',
  rewritten: null,
} as const
const follow = (d: FixtureData, id: string) => void (d.area.remotes[id] = { remote: { ...REMOTE }, assets: null })
const failJob = () =>
  Object.assign(connectJob(), { state: 'failed', code: 'stalled', error: 'It was given up.', retryable: true })

// Fills in the plain form and sends it. `before` is what happens just before it is sent.
async function send(url: string, before?: () => void) {
  if (!slot('change-own')) {
    await change()
    await click(placeRow('own'))
  }
  await settle(() => button(tgd.advanced) !== undefined || input(t.remote.url) !== null, 'the form')
  await click(button(tgd.advanced))
  await settle(() => input(t.remote.url) !== null, 'the plain form')
  await type(input(t.remote.url), url)
  await settle(() => input(t.remote.tokenField) !== null, 'the token field')
  await type(input(t.remote.tokenField), 'secret-token')
  before?.()
  await click(button(t.remote.connect))
}

describe('a connection the server carries out as a job', () => {
  it('shows no progress for one that is answered at once', async () => {
    await open()
    let seen = false
    const watch = new MutationObserver(() => (seen ||= kind() === 'connecting'))
    watch.observe(document.body, { childList: true, subtree: true })
    await send('https://git.example.com/kazuha/notes.git')
    await settle(() => button(tm.card.manage) !== undefined, 'the remote')
    watch.disconnect()
    expect(seen).toBe(false)
    expect(asked('/remote', 'PUT')).toBe(1)
  })

  it('shows nothing of the job while the request is still waited for', async () => {
    await open()
    const held = m!.fx.data
    let answer: () => void = () => {}
    const real = globalThis.fetch
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (...args) => {
      const r = await real(...args)
      if ((args[1]?.method ?? '') === 'PUT') await new Promise<void>((ok) => (answer = ok))
      return r
    })
    await send('https://git.example.com/kazuha/slow.git')
    await settle(() => held.area.connects[space] !== undefined, 'the job on the server')
    await act(async () => void (await m!.qc.invalidateQueries({ queryKey: ['space', space, 'connect-job'] })))
    expect(kind()).not.toBe('connecting')
    expect(text()).toContain(t.remote.connecting)
    await act(async () => answer())
    await settle(() => kind() === 'connecting', 'the job once the server says it goes on')
    spy.mockRestore()
  })

  it('goes from the form to the progress and then to the remote, and asks no more', async () => {
    await open()
    await send('https://git.example.com/kazuha/slow.git')
    await settle(() => kind() === 'connecting', 'the progress')
    expect(input(t.remote.url)).toBeNull()
    // Nothing of the token stays.
    expect(document.body.innerHTML).not.toContain('secret-token')
    const run = m!.fx.data.area.connects[space]
    connectJob().created = new Date(Date.now() - 60_000).toISOString()
    await m!.qc.invalidateQueries({ queryKey: ['space', space, 'connect-job'] })
    run.since = Date.now() - 21_000
    await settle(() => button(tm.card.manage) !== undefined, 'the remote')
    expect(kind()).not.toBe('connecting')
    await wait(60)
    const n = asked('/remote/job')
    await wait(120)
    expect(asked('/remote/job')).toBe(n)
  })

  it('shows where a connection stands when the page is opened, with its step and bytes', async () => {
    await open(connect('running'))
    await settle(() => slot('connect-progress') !== null, 'the progress')
    const p = slot('connect-progress')!.textContent!
    expect(p).toContain(tm.card.step(3, 5))
    expect(p).toContain(tm.job.bytes('320 MB', '768 MB'))
    expect(slot('storage-title')!.textContent).toBe(tm.card.connectingTo('kazuha/notes'))
    expect(line()).toBe(tm.card.leave)
    // To a screen reader the step in words, and none of the numbers that change by the second.
    expect(slot('storage-said')!.textContent).toContain(tm.job.connectSteps.upload)
    expect(slot('storage-said')!.textContent).not.toContain('MB')
    expect(button(tm.card.change)).toBeUndefined()
    expect(slot('connect-progress')!.querySelector('[role="progressbar"]')).not.toBeNull()
    expect(input(t.remote.url)).toBeNull()
  })

  it('shows no bar and no numbers while the totals are not known', async () => {
    await open(connect('unknown'))
    await settle(() => slot('connect-progress') !== null, 'the progress')
    expect(slot('connect-progress')!.textContent).toContain(tm.job.connectSteps.history)
    expect(slot('connect-progress')!.querySelector('[role="progressbar"]')).toBeNull()
  })

  it('says when one that waits goes on, and asks less often meanwhile', async () => {
    await open(connect('waiting'))
    await settle(() => slot('connect-progress') !== null, 'the progress')
    expect(line()).toBe(tm.job.waiting(momentText(connectJob().notBefore!)))
    const n = asked('/remote/job')
    await wait(200)
    expect(asked('/remote/job') - n).toBeLessThanOrEqual(1)
  })

  it('only names one that began a moment ago', async () => {
    await open((d, id) => {
      const job = sceneOfConnect(d, id, 'running', Date.now())
      job.created = new Date(Date.now() - 1000).toISOString()
    })
    await settle(() => kind() === 'connecting', 'the connection')
    expect(slot('connect-progress')).toBeNull()
    expect(slot('storage-title')!.textContent).toBe(tm.card.connectingTo('kazuha/notes'))
  })

  it('asks no more once it knows that there is none', async () => {
    await open()
    await settle(() => asked('/remote/job') > 0 && asked('/storage/move') > 0, 'the two questions')
    await wait(60)
    const n = [asked('/remote/job'), asked('/storage/move')]
    await wait(200)
    expect([asked('/remote/job'), asked('/storage/move')]).toEqual(n)
  })

  it('stops asking when the page goes', async () => {
    await open(connect('running'))
    await settle(() => asked('/remote/job') > 2, 'the polling')
    const { requests } = m!
    await m!.unmount()
    m = undefined
    const n = requests.length
    await wait(120)
    expect(requests.length).toBe(n)
  })

  it('names the pause of the last step while it lasts', async () => {
    await open((d, id) => void Object.assign(sceneOfConnect(d, id, 'running', Date.now()), { step: 'switch' }))
    await settle(() => slot('connect-progress') !== null, 'the progress')
    expect(line()).toBe(tm.card.switching)
    expect(slot('connect-progress')!.textContent).toContain(tm.card.step(5, 5))
  })

  it('gives the reason of a failure and tries it again', async () => {
    await open(connect('unreached'))
    await settle(() => slot('connect-failed') !== null, 'the failure')
    expect(reason()).toBe(apiErrorText('remote_unavailable', {}))
    await click(button(tm.card.retry))
    await settle(() => kind() === 'connecting', 'the progress')
    expect(slot('connect-failed')).toBeNull()
    expect(asked('/remote/job/retry', 'POST')).toBe(1)
  })

  it('offers to start again where the job says so, and asks first', async () => {
    await open((d, id) => {
      Object.assign(sceneOfConnect(d, id, 'unreached', Date.now()), { code: 'history_incomplete', startAgain: true })
    })
    await settle(() => button(t.remote.startAgain) !== undefined, 'the offer')
    await click(button(t.remote.startAgain))
    const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
    await settle(() => dialog() !== null, 'the question')
    expect(dialog()!.textContent).toContain(t.remote.startAgainBody)
    expect(asked('/remote/job/retry', 'POST')).toBe(0)
    await click(button(t.remote.startAgainConfirm, dialog()!))
    await settle(() => asked('/remote/job/retry', 'POST') === 1, 'the request')
    const sent = m!.requests.find((r) => r.method === 'POST' && r.url.endsWith('/remote/job/retry'))!
    expect(JSON.parse(sent.body!)).toEqual({ startAgain: true })
  })

  it('offers no retry for a refusal, and says which it was', async () => {
    await open(connect('denied'))
    await settle(() => slot('connect-failed') !== null, 'the failure')
    expect(reason()).toBe(tm.connect.refused.credential)
    expect(button(tm.card.retry)).toBeUndefined()
    expect(line()).toBe(tm.card.still(tm.to.server))
    // To the form instead.
    await click(button(tm.connect.again))
    await settle(() => slot('change-own') !== null, 'the form')
  })

  it.each([
    ['both_have_content', tm.connect.refused.content],
    ['remote_refused', tm.connect.refused.credential],
    ['connection_refused', tm.connect.refused.platform],
    ['connection_not_allowed', tm.connect.refused.rule],
  ] as const)('tells a refusal by its code, not by its sentence: %s', async (code, words) => {
    await open((d, id) => {
      Object.assign(sceneOfConnect(d, id, 'denied', Date.now()), { code, error: 'Another sentence.' })
    })
    await settle(() => slot('connect-failed') !== null, 'the failure')
    expect(reason()).toBe(words)
  })

  it.each([false, true])('fills in the token form with what the connection was for (follows one: %s)', async (has) => {
    await open((d, id) => {
      Object.assign(sceneOfConnect(d, id, 'token', Date.now()), {
        address: 'https://git.example.com/mei/plans.git',
        branch: 'trunk',
      })
      if (has) follow(d, id)
    })
    await settle(() => slot('connect-failed') !== null, 'the failure')
    await click(button(tm.card.retry))
    await settle(() => input(t.remote.tokenField) !== null, 'the token form')
    expect(input(t.remote.url).value).toBe('https://git.example.com/mei/plans.git')
    expect(input(t.remote.branch).value).toBe('trunk')
    expect(input(t.remote.tokenField).value).toBe('')
  })

  it('leaves the retry to the person who started it', async () => {
    await open((d, id) => {
      sceneOfConnect(d, id, 'unreached', Date.now()).madeBy = { id: 'other', username: 'mei' }
    })
    await settle(() => slot('connect-failed') !== null, 'the failure')
    expect(button(tm.card.retry)).toBeUndefined()
    expect(slot('connect-failed')!.textContent).toContain(tm.connect.startedBy('mei'))
  })

  it('asks for the token again when it is no longer kept', async () => {
    await open(connect('token'))
    await settle(() => slot('connect-failed') !== null, 'the failure')
    await click(button(tm.card.retry))
    await settle(() => reason() === tm.connect.tokenTitle, 'the question')
    expect(text()).toContain(tm.connect.tokenBody)
    // Closed by accident, it is one press away.
    expect(button(tm.connect.enterToken)).toBeDefined()
    expect(button(tm.card.retry)).toBeUndefined()
    expect(input(t.remote.tokenField)).not.toBeNull()
  })

  it('keeps a failure that was dismissed away, also when the page is opened again', async () => {
    await open(connect('denied'))
    await settle(() => slot('connect-failed') !== null, 'the failure')
    await click(button(tm.card.close))
    await settle(() => slot('connect-failed') === null, 'it gone')
    expect(localStorage.getItem(`pb.connect-seen.${space}`)).toBe(connectJob().id)
  })

  it('has the address in the form again after a failure, and never the token', async () => {
    await open()
    await send('https://git.example.com/kazuha/denied.git')
    await settle(() => kind() === 'connecting', 'the progress')
    m!.fx.data.area.connects[space].since = Date.now() - 10_000
    await settle(() => slot('connect-failed') !== null, 'the failure')
    await click(button(tm.connect.again))
    await settle(() => input(t.remote.url) !== null, 'the form')
    expect(input(t.remote.url).value).toBe('https://git.example.com/kazuha/denied.git')
    expect(input(t.remote.tokenField).value).toBe('')
  })

  it('does not take a busy space for one with content of its own', async () => {
    await open()
    m!.fx.fail('PUT', '/api/spaces/:space/remote', 409, { code: 'busy', message: 'it is being moved' })
    await send('https://git.example.com/kazuha/notes.git')
    await settle(() => text().includes(t.remote.failed), 'the refusal')
    expect(text()).not.toContain(t.remote.conflictTitle)
  })
})

describe('a failure and what is said of it', () => {
  it.each([false, true])(
    'keeps the token form and its error when the server refuses it (follows one: %s)',
    async (has) => {
      await open((d, id) => {
        sceneOfConnect(d, id, 'token', Date.now())
        if (has) follow(d, id)
      })
      await settle(() => slot('connect-failed') !== null, 'the failure')
      await click(button(tm.card.retry))
      await settle(() => input(t.remote.tokenField) !== null, 'the token form')
      await type(input(t.remote.url), 'https://git.example.com/kazuha/notes.git')
      await type(input(t.remote.tokenField), 'secret-token')
      m!.fx.fail('PUT', '/api/spaces/:space/remote', 502, { code: 'unavailable', message: 'x' })
      await click(button(has ? t.remote.saveChanges : t.remote.connect))
      await settle(() => asked('/remote', 'PUT') === 1, 'the request')
      await settle(() => text().includes(t.remote.unreachableTitle), 'the refusal')
      await wait(100)
      expect(text()).toContain(t.remote.unreachableTitle)
      expect(input(t.remote.tokenField).value).toBe('secret-token')
    },
  )

  it('tells the failure of a later connection after the form was refused', async () => {
    await open()
    // Somebody else connects the space meanwhile.
    await send('https://git.example.com/kazuha/notes.git', () => {
      sceneOfConnect(m!.fx.data, space, 'running', Date.now()).madeBy = { id: 'other', username: 'mei' }
    })
    await settle(() => kind() === 'connecting', 'the progress')
    failJob()
    await settle(() => slot('connect-failed') !== null, 'the failure')
    expect(reason()).toBe(apiErrorText('stalled', {}))
  })

  it('tells the failure of its own connection whose answer was lost', async () => {
    await open()
    const spy = loseAnswers('PUT', '/remote')
    await send('https://git.example.com/kazuha/slow.git')
    await settle(() => kind() === 'connecting', 'the progress')
    spy.mockRestore()
    m!.fx.data.area.connects[space].held = true
    failJob()
    await settle(() => slot('connect-failed') !== null, 'the failure')
    expect(button(tm.card.retry)).not.toBeUndefined()
  })

  it('leaves the reason to the form when what it sent failed at once', async () => {
    await open()
    m!.fx.fail('PUT', '/api/spaces/:space/remote', 503, { code: 'unavailable', message: 'x' })
    // The server has a job for that too.
    sceneOfConnect(m!.fx.data, space, 'unreached', Date.now())
    await send('https://git.example.com/kazuha/notes.git')
    await settle(() => text().includes(t.remote.unreachableTitle), 'the refusal')
    await wait(100)
    expect(slot('connect-failed')).toBeNull()
  })

  it.each([
    ['repo_in_use', 409],
    ['connection_expired', 409],
    ['rate_limited', 429],
    ['unavailable', 502],
    ['remote_required', 409],
  ] as const)('says why a retry was refused before it began: %s', async (code, status) => {
    await open(connect('unreached'))
    await settle(() => slot('connect-failed') !== null, 'the failure')
    m!.fx.fail(
      'POST',
      '/api/spaces/:space/remote/job/retry',
      status,
      { code, message: 'raw words' },
      { headers: status === 429 ? { 'Retry-After': '120' } : {} },
    )
    await click(button(tm.card.retry))
    await settle(() => reason() !== apiErrorText('remote_unavailable', {}), 'the refusal')
    const said = reason()!
    expect(said).not.toContain('raw words')
    expect(said).toBe(code === 'unavailable' ? tm.connect.notReached : apiErrorText(code, {}))
  })

  it('says only what the new job says when a retry ran and failed', async () => {
    await open(connect('unreached'))
    await settle(() => slot('connect-failed') !== null, 'the failure')
    m!.fx.fail('POST', '/api/spaces/:space/remote/job/retry', 409, { code: 'repo_in_use', message: 'x' })
    sceneOfConnect(m!.fx.data, space, 'stalled', Date.now())
    await click(button(tm.card.retry))
    await settle(() => reason() === apiErrorText('stalled', {}), 'the new reason')
  })

  it('says of a lost right that it was of the person who started it', async () => {
    await open((d, id) => {
      const job = sceneOfConnect(d, id, 'denied', Date.now())
      job.code = 'forbidden'
      job.madeBy = { id: 'other', username: 'mei' }
    })
    await settle(() => slot('connect-failed') !== null, 'the failure')
    expect(reason()).toBe(tm.connect.noRight)
    expect(button(tm.card.retry)).toBeUndefined()
    expect(button(tm.connect.again)).toBeDefined()
  })

  it('does not show an earlier failure over a connection that was just made', async () => {
    await open(connect('denied'))
    await settle(() => slot('connect-failed') !== null, 'the failure')
    const real = globalThis.fetch
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (...args) => {
      if (String(args[0]).endsWith('/remote/job') && asked('/remote', 'PUT') > 0)
        await new Promise((r) => setTimeout(r, 300))
      return real(...args)
    })
    await click(button(tm.connect.again))
    await send('https://git.example.com/kazuha/notes.git')
    await settle(() => button(tm.card.manage) !== undefined, 'the remote')
    // It fades away; what counts is that it is not said again, above the repository.
    expect(slot('connect-failed')?.textContent ?? '').not.toContain(tm.connect.refused.credential)
    await wait(100)
    expect(slot('connect-failed')?.textContent ?? '').not.toContain(tm.connect.refused.credential)
    spy.mockRestore()
  })
})

describe('what somebody else starts while the page is open', () => {
  const offered = () => settle(() => button(tm.card.change) !== undefined, 'the offer')

  it('follows a move after connecting was refused for it', async () => {
    await open(undefined, true)
    await offered()
    sceneOfMove(m!.fx.data, space, 'uploading', Date.now())
    await send('https://git.example.com/kazuha/notes.git')
    await settle(() => slot('move-progress') !== null, 'the move')
    expect(button(tm.card.change)).toBeUndefined()
    expect(slot('change-own')).toBeNull()
  })

  it('follows a move after moving was refused for it, and keeps no old refusal', async () => {
    await open(undefined, true)
    await offered()
    sceneOfMove(m!.fx.data, space, 'uploading', Date.now())
    await moveIt()
    await settle(() => slot('move-progress') !== null, 'the move')
    Object.assign(moveJob(), { state: 'failed', error: 'x' })
    delete m!.fx.data.admin.storageMoves[space]
    await settle(() => slot('move-ended') !== null, 'the failure')
    expect(reason()).toBe(tm.failures.internal)
  })

  it('follows a connection after moving was refused for it', async () => {
    await open(undefined, true)
    await offered()
    sceneOfConnect(m!.fx.data, space, 'running', Date.now())
    await moveIt()
    await settle(() => kind() === 'connecting', 'the connection')
  })

  it('follows a move after disconnecting was refused for it', async () => {
    await open(follow, true)
    await manage()
    sceneOfMove(m!.fx.data, space, 'uploading', Date.now())
    await click(button(t.remote.disconnect))
    await settle(() => button(t.remote.disconnectConfirm) !== undefined, 'the question')
    await click(button(t.remote.disconnectConfirm))
    await settle(() => slot('move-progress') !== null, 'the move')
  })

  it('follows a move after a retry was refused for it', async () => {
    await open(connect('unreached'), true)
    await settle(() => slot('connect-failed') !== null, 'the failure')
    sceneOfMove(m!.fx.data, space, 'uploading', Date.now())
    m!.fx.fail('POST', '/api/spaces/:space/remote/job/retry', 409, { code: 'busy', message: 'it is being moved' })
    await click(button(tm.card.retry))
    await settle(() => slot('move-progress') !== null, 'the move')
  })

  it('looks again when the person comes back to the page', async () => {
    await open(undefined, true)
    await offered()
    await wait(60)
    sceneOfMove(m!.fx.data, space, 'uploading', Date.now())
    await comeBack()
    await settle(() => slot('move-progress') !== null, 'the move')
    delete m!.fx.data.admin.storageMoves[space]
    Object.assign(moveJob(), { state: 'failed', error: 'x' })
    await settle(() => slot('move-ended') !== null, 'the failure')
    await click(button(tm.card.close))
    await offered()
    sceneOfConnect(m!.fx.data, space, 'running', Date.now())
    await comeBack()
    await settle(() => kind() === 'connecting', 'the connection')
  })

  it('shows the repository when the answer was lost and the space is connected', async () => {
    await open()
    const spy = loseAnswers('PUT', '/remote')
    await send('https://git.example.com/kazuha/notes.git')
    await settle(() => button(tm.card.manage) !== undefined, 'the remote')
    expect(text()).not.toContain(t.remote.failed)
    expect(button(tgd.advanced)).toBeUndefined()
    spy.mockRestore()
  })

  it('closes the form of a connection that was changed when the answer was lost', async () => {
    await open(follow)
    await manage()
    await click(button(t.remote.editConnection))
    await settle(() => input(t.remote.url) !== null, 'the form')
    await type(input(t.remote.url), 'https://git.example.com/kazuha/new.git')
    const spy = loseAnswers('PUT', '/remote')
    await click(button(t.remote.saveChanges))
    await settle(
      () => slot('storage-title')!.textContent === 'kazuha/new' && button(t.remote.saveChanges) === undefined,
      'the new address',
    )
    spy.mockRestore()
  })

  it('shows where the space is when it was moved there meanwhile', async () => {
    await open(undefined, true)
    await offered()
    sceneOfMove(m!.fx.data, space, 'moved', Date.now())
    await moveIt()
    await settle(() => button(tm.card.manage) !== undefined, 'the remote')
    await settle(() => button(tm.card.change) === undefined, 'no offer')
    expect(slot('storage-title')!.textContent).toBe(tm.places.tenant)
  })
})

describe('a storage move the server carries out as a job', () => {
  it('shows where it stands when the page is opened, and keeps the repository settings closed', async () => {
    await open(move('uploading'), true)
    await settle(() => slot('move-progress') !== null, 'the progress')
    const p = slot('move-progress')!.textContent!
    expect(p).toContain(tm.card.step(3, 5))
    expect(p).toContain(tm.job.bytes('412 MB', '1.3 GB'))
    expect(slot('storage-title')!.textContent).toBe(tm.card.movingTo(tm.to.tenant))
    expect(line()).toBe(tm.card.leave)
    expect(slot('storage-card')!.querySelector('button')).toBeNull()
  })

  it('says when one that waits goes on', async () => {
    await open(move('waiting'), true)
    await settle(() => slot('move-progress') !== null, 'the progress')
    expect(line()).toBe(tm.job.waiting(momentText(moveJob().notBefore!)))
  })

  it('says that one between two of its repositories goes on, not that it begins', async () => {
    await open((d, id) => {
      const job = sceneOfMove(d, id, 'waiting', Date.now())
      delete job.notBefore
    }, true)
    await settle(() => slot('move-progress') !== null, 'the progress')
    expect(line()).toBe(tm.job.queuedAgain)
    expect(slot('move-progress')!.textContent).toContain(tm.card.step(2, 5))
  })

  it.each(Object.keys(tm.failures) as (keyof typeof tm.failures)[])('says why it failed: %s', async (code) => {
    await open((d, id) => {
      Object.assign(sceneOfMove(d, id, 'failed', Date.now()), { code, error: 'raw text' })
    }, true)
    await settle(() => slot('move-ended') !== null, 'the end')
    expect(reason()).toBe(tm.failures[code])
    expect(line()).toBe(tm.card.still(tm.to.server))
    expect(document.body.textContent).not.toContain('raw text')
  })

  it.each([
    ['may_follow_either', tm.ended.unsettled],
    ['saved_here_only', tm.ended.unsent],
  ] as const)('does not say that the space is where it was when it is not: %s', async (code, words) => {
    await open((d, id) => {
      Object.assign(sceneOfMove(d, id, 'failed', Date.now()), { code, error: 'x' })
    }, true)
    await settle(() => slot('move-ended') !== null, 'the end')
    expect(reason()).toBe(words)
    expect(line()).toBeUndefined()
    // Only an administrator can go on from there.
    expect(button(tm.card.retry)).toBeUndefined()
  })

  it('never shows what Git or the platform said of a failure', async () => {
    // One that failed before the server gave codes.
    await open((d, id) => {
      Object.assign(sceneOfMove(d, id, 'failed', Date.now()), { code: undefined, error: 'raw text of the platform' })
    }, true)
    await settle(() => slot('move-ended') !== null, 'the end')
    expect(reason()).toBe(tm.failures.internal)
    expect(document.body.textContent).not.toContain('raw text')
    // It goes on from here, to the same place.
    await click(button(tm.card.retry))
    await settle(() => kind() === 'moving', 'the move')
    expect(m!.requests.findLast((r) => r.method === 'POST')!.body).toBe(JSON.stringify({ mode: 'tenant' }))
  })

  it('keeps a failure that was dismissed away, and the focus on the card', async () => {
    await open(move('failed'), true)
    await settle(() => slot('move-ended') !== null, 'the end')
    await click(button(tm.card.close))
    await settle(() => kind() === 'place', 'it gone')
    expect(localStorage.getItem(`pb.move-seen.${space}`)).toBe(moveJob().id)
    expect(document.activeElement).toBe(slot('storage-card'))
  })

  it('tells the cooldown before the person tries', async () => {
    await open(move('cooldown'), true)
    await change()
    const at = m!.fx.call('GET', `/api/spaces/${space}/storage/move`).body.retryAt as string
    await settle(() => placeRow('tenant')!.textContent!.includes(tm.change.wait(dayText(at))), 'the cooldown')
    // A line that says why, and no button that cannot be pressed.
    expect(placeRow('tenant')!.tagName).toBe('DIV')
    expect(placeRow('own')!.tagName).toBe('BUTTON')
    expect(asked('/storage/move', 'POST')).toBe(0)
  })

  it('is not held by a cooldown that is over', async () => {
    await open((d, id) => {
      sceneOfMove(d, id, 'cooldown', Date.now()).updated = new Date(Date.now() - 24 * 3600_000 + 1500).toISOString()
    }, true)
    await change()
    await settle(() => placeRow('tenant')!.tagName === 'BUTTON', 'the end of the wait')
  })

  it('says when a move was done and until when it stays there', async () => {
    await open(move('moved'), true)
    const at = () => m!.fx.call('GET', `/api/spaces/${space}/storage/move`).body
    await settle(() => line() === tm.card.movedUntil(dayText(moveJob().updated), dayText(at().retryAt as string)), 'it')
    expect(slot('storage-title')!.textContent).toBe(tm.places.tenant)
    expect(button(tm.card.change)).toBeUndefined()
  })

  it('says when, for a move refused by a cooldown the page did not know of', async () => {
    await open(undefined, true)
    const at = new Date(Date.now() + 3600_000).toISOString()
    m!.fx.fail('POST', '/api/spaces/:id/storage/move', 409, { code: 'move_cooldown', message: 'x', retryAt: at })
    await moveIt()
    await settle(() => slot('change-confirm')!.textContent!.includes(tm.cooldown(momentText(at))), 'the refusal')
    expect(button(tm.change.start)).toBeDefined()
  })
})

describe('the dialog that changes the place', () => {
  const escape = () =>
    act(
      async () =>
        void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    )

  it('has what was typed, the token too, when it was closed by accident, and gives the focus back', async () => {
    await open()
    await change()
    await click(placeRow('own'))
    await click(button(tgd.advanced))
    await settle(() => input(t.remote.url) !== null, 'the form')
    await type(input(t.remote.url), 'https://git.example.com/kazuha/notes.git')
    await settle(() => input(t.remote.tokenField) !== null, 'the token field')
    await type(input(t.remote.tokenField), 'secret-token')
    await escape()
    await settle(() => slot('change-own') === null, 'it closed')
    await settle(() => document.activeElement === button(tm.card.change), 'the focus')
    await click(button(tm.card.change))
    await settle(() => input(t.remote.tokenField) !== null, 'the form again')
    expect(input(t.remote.url).value).toBe('https://git.example.com/kazuha/notes.git')
    expect(input(t.remote.tokenField).value).toBe('secret-token')
  })

  it('goes back to the places, with the focus on the one that was looked at', async () => {
    await open(undefined, true)
    await change()
    await click(placeRow('tenant'))
    await settle(() => slot('change-confirm') !== null, 'the word before it')
    expect(slot('change-confirm')!.textContent).toContain(tm.change.keeps.server)
    await click(button(tm.change.back))
    await settle(() => slot('change-places') !== null, 'the places')
    expect(document.activeElement).toBe(placeRow('tenant'))
    expect(asked('/storage/move', 'POST')).toBe(0)
  })

  it('offers the way back to the server, but not while the attachments are elsewhere', async () => {
    await open(follow)
    await change()
    expect(placeRow('server')!.tagName).toBe('BUTTON')
    expect(placeRow('own')).toBeNull()
    await m!.unmount()
    await open((d, id) => {
      follow(d, id)
      d.area.remotes[id].assets = {
        provider: 'bucket',
        url: '',
        branch: '',
        state: 'ok',
        error: '',
      } as unknown as (typeof d.area.remotes)[string]['assets']
    })
    await wait(100)
    // The one place there would be says why not, so the dialog opens for that.
    await change()
    await settle(() => placeRow('server')!.textContent!.includes(tm.change.assetsFirst), 'the reason')
    expect(placeRow('server')!.tagName).toBe('DIV')
  })
})

describe('the repository a space follows', () => {
  const inState = (state: 'offline' | 'error' | 'rewritten') => (d: FixtureData, id: string) =>
    void (d.area.remotes[id] = {
      remote: {
        ...REMOTE,
        state,
        error: state === 'error' ? 'authentication failed' : '',
        rewritten: state === 'rewritten' ? { lastGood: 'a1b2c3d', remote: 'e4f5a6b' } : null,
      },
      assets: null,
    })

  it.each([
    ['offline', t.remote.offlineTitle],
    ['error', t.remote.errorTitle],
    ['rewritten', t.remote.rewrittenTitle],
  ] as const)('says in the card what is wrong with the sync, with the way to try it: %s', async (state, title) => {
    await open(inState(state))
    await settle(() => slot('remote-trouble') !== null, 'the trouble')
    expect(slot('storage-card')!.contains(slot('remote-trouble'))).toBe(true)
    expect(slot('remote-trouble')!.textContent).toContain(title)
    expect(slot('storage-title')!.textContent).toBe('kazuha/old')
    expect(button(t.remote.syncNow, slot('remote-trouble')!)).toBeDefined()
    expect(button(tm.card.manage)).toBeDefined()
  })

  it('accepts a rewritten history after asking, with the two commits named', async () => {
    await open(inState('rewritten'))
    await settle(() => button(t.remote.accept) !== undefined, 'the way to accept it')
    await click(button(t.remote.accept))
    await settle(() => button(t.remote.acceptConfirm) !== undefined, 'the question')
    expect(text()).toContain('a1b2c3d')
    expect(text()).toContain('e4f5a6b')
    await click(button(t.remote.acceptConfirm))
    await settle(() => m!.requests.some((r) => r.method === 'POST' && r.url.includes('/remote/accept')), 'the request')
  })

  it('has its address, its state, the change and the way out in one dialog, and is on the server after', async () => {
    await open(follow)
    await manage()
    const details = slot('remote-details')!
    expect(details.textContent).toContain(REMOTE.url)
    expect(details.textContent).toContain(t.remote.state.ok)
    expect(button(t.remote.syncNow, details)).toBeDefined()
    expect(button(t.remote.editConnection, details)).toBeDefined()
    await click(button(t.remote.disconnect, details))
    await settle(() => button(t.remote.disconnectConfirm) !== undefined, 'the question')
    await click(button(t.remote.disconnectConfirm))
    await settle(() => slot('storage-title')!.textContent === tm.places.server, 'the server')
    await settle(() => slot('remote-details') === null, 'the dialog closed')
  })
})

describe('the form and what comes after it', () => {
  const PLANS = 'https://git.example.com/mei/plans.git'
  // The connection of another device asks for its token again.
  async function atToken(has: boolean) {
    await open((d, id) => {
      Object.assign(sceneOfConnect(d, id, 'token', Date.now()), { address: PLANS, branch: 'trunk' })
      if (has) follow(d, id)
    })
    await settle(() => slot('connect-failed') !== null, 'the failure')
    await click(button(tm.card.retry))
    await settle(() => input(t.remote.tokenField) !== null, 'the token form')
  }

  it('tells the failure of its own connection that had ended when its answer was lost', async () => {
    await open()
    const real = globalThis.fetch
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (...args) => {
      const r = await real(...args)
      if (args[1]?.method !== 'PUT') return r
      m!.fx.data.area.connects[space].held = true
      Object.assign(connectJob(), { state: 'failed', code: 'remote_refused', error: 'x', retryable: false })
      throw new TypeError('Failed to fetch')
    })
    await send('https://git.example.com/kazuha/slow.git')
    await settle(() => slot('connect-failed') !== null, 'the failure')
    spy.mockRestore()
    expect(reason()).toBe(tm.connect.refused.credential)
    // The form does not say beside it that nothing is known.
    expect(text()).not.toContain(t.remote.failed)
  })

  it('does not open the form again over a space that has moved to the organization’s storage', async () => {
    await open(follow, true)
    await manage()
    await click(button(t.remote.editConnection))
    await settle(() => input(t.remote.url) !== null, 'the form')
    sceneOfMove(m!.fx.data, space, 'uploading', Date.now())
    await click(button(t.remote.saveChanges))
    await settle(() => slot('move-progress') !== null, 'the move')
    await settle(() => button(t.remote.saveChanges) === undefined, 'the form closed')
    Object.assign(m!.fx.data.admin.storageMoves[space], { held: false, since: Date.now() - 60_000 })
    await settle(() => slot('storage-title')!.textContent === tm.places.tenant, 'the new place')
    await wait(400)
    expect(button(t.remote.saveChanges)).toBeUndefined()
  })

  it('edits the present repository after the failure of another was dismissed', async () => {
    await atToken(true)
    await click(button(t.remote.cancelEdit))
    await act(
      async () =>
        void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    )
    await click(button(tm.card.close))
    await settle(() => slot('connect-failed') === null, 'the failure gone')
    await manage()
    await click(button(t.remote.editConnection))
    await settle(() => input(t.remote.url) !== null, 'the form')
    expect(input(t.remote.url).value).toBe(REMOTE.url)
    expect(input(t.remote.branch).value).toBe(REMOTE.branch)
  })

  it.each([false, true])(
    'has what was typed into the token form after that fails too (follows one: %s)',
    async (has) => {
      await atToken(has)
      await type(input(t.remote.url), 'https://git.example.com/mei/denied.git')
      await type(input(t.remote.username), 'mei')
      await type(input(t.remote.tokenField), 'secret-token')
      await click(button(has ? t.remote.saveChanges : t.remote.connect))
      await settle(() => kind() === 'connecting', 'the progress')
      m!.fx.data.area.connects[space].since = Date.now() - 10_000
      await settle(() => slot('connect-failed') !== null, 'the failure')
      await click(button(tm.connect.again))
      await settle(() => input(t.remote.tokenField) !== null, 'the form')
      expect(input(t.remote.url).value).toBe('https://git.example.com/mei/denied.git')
      expect(input(t.remote.branch).value).toBe('trunk')
      expect(input(t.remote.username).value).toBe('mei')
      expect(input(t.remote.tokenField).value).toBe('')
    },
  )

  it('keeps the progress of a move when an older question about it is answered later', async () => {
    await open(undefined, true)
    await settle(() => button(tm.card.change) !== undefined, 'the offer')
    await wait(60)
    const real = globalThis.fetch
    let first = true
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (...args) => {
      const r = await real(...args)
      if ((args[1]?.method ?? 'GET') === 'GET' && String(args[0]).endsWith('/storage/move') && first) {
        first = false
        await new Promise((ok) => setTimeout(ok, 300))
      }
      return r
    })
    await comeBack()
    await moveIt()
    await settle(() => slot('move-progress') !== null, 'the move')
    await wait(600)
    spy.mockRestore()
    expect(first).toBe(false)
    expect(slot('move-progress')).not.toBeNull()
  })

  it.each([
    ['the repository could not be reached', false],
    ['could not reach the remote', false],
    ['the remote did not accept the push; a rule of the repository may forbid it', true],
  ])('says once that a repository was not reached: %s', async (message, shown) => {
    await open()
    m!.fx.fail('PUT', '/api/spaces/:space/remote', 503, { code: 'unavailable', message })
    await send('https://git.example.com/kazuha/notes.git')
    await settle(() => text().includes(t.remote.unreachableTitle), 'the refusal')
    expect(text()).toContain(t.remote.unreachableAdvice)
    expect(text().includes(message)).toBe(shown)
  })
})

// docs/api.md, "When the old repository is gone": the space can begin again in the new repository, once the person has
// been told that earlier versions are lost.
describe('a repository that cannot give the old versions', () => {
  const refuse = (more: Record<string, unknown>) =>
    m!.fx.fail(
      'PUT',
      '/api/spaces/:space/remote',
      409,
      { code: 'history_incomplete', message: 'raw words', ...more },
      { times: 1 },
    )
  const sent = () =>
    m!.requests
      .filter((r) => r.method === 'PUT' && r.url === `/api/spaces/${space}/remote`)
      .map((r) => JSON.parse(r.body!) as Record<string, unknown>)
  const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
  const offered = async () => {
    await open()
    await send('https://git.example.com/kazuha/notes.git', () => refuse({ startAgain: true }))
    await settle(() => button(t.remote.startAgain) !== undefined, 'the offer')
  }

  it('offers to start again from the current version, and sends the same request with the word', async () => {
    await offered()
    expect(dialog()).toBeNull()
    await click(button(t.remote.startAgain))
    await settle(() => dialog() !== null, 'the question')
    expect(dialog()!.textContent).toContain(t.remote.startAgainTitle)
    expect(dialog()!.textContent).toContain(t.remote.startAgainBody)
    expect(sent()).toHaveLength(1)
    await click(button(t.remote.startAgainConfirm, dialog()!))
    await settle(() => sent().length === 2, 'the request')
    expect(sent()[1]).toEqual({ ...sent()[0], startAgain: true })
    await settle(() => button(tm.card.manage) !== undefined, 'the remote')
  })

  it('sends nothing when the person does not agree', async () => {
    await offered()
    await click(button(t.remote.startAgain))
    await settle(() => dialog() !== null, 'the question')
    await click(button(t.remote.disconnectCancel, dialog()!))
    await settle(() => dialog() === null, 'closed')
    expect(sent()).toHaveLength(1)
  })

  it('takes the offer away once what would be sent has changed', async () => {
    await offered()
    await type(input(t.remote.url), 'https://git.example.com/kazuha/other.git')
    await settle(() => button(t.remote.startAgain) === undefined, 'no offer')
  })

  it('offers nothing when the server does not', async () => {
    await open()
    await send('https://git.example.com/kazuha/notes.git', () => refuse({}))
    await settle(() => text().includes(apiErrorText('history_incomplete', {})!), 'the refusal')
    expect(button(t.remote.startAgain)).toBeUndefined()
  })
})
