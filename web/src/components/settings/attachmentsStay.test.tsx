// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { adminOf } from '@/api/fixtures/data/scenes'
import type { RemovedAttachment } from '@/api/types'
import { t } from '@/i18n'
import { pollMs } from '@/api/manage'
import { tgd } from '@/i18n/guide'
import { tm } from '@/i18n/moves'
import { ts } from '@/i18n/storage'
import { formatBytes } from '@/lib/bytes'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// A space with attachments on the server is connected to a repository, or moved to the organization's storage
// (docs/api.md, "Attachments on the server's disk"): the person is told that the attachments stay, and only what they
// confirm after that says so to the server.

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  pollMs.value = 20
})

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  pollMs.value = 1000
})

const routes = (
  <Routes>
    <Route path="/settings/:section?" element={<SettingsRoute />} />
    <Route path="*" element={<div>elsewhere</div>} />
  </Routes>
)
const card = () => document.querySelector<HTMLElement>('[data-slot="storage-card"]')
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)
const place = (mode: string) => document.querySelector<HTMLElement>(`[data-place="${mode}"]`)
const notice = () => document.querySelector<HTMLElement>('[data-slot="attachments-stay"]')
const sent = (method: string, suffix: string) =>
  m!.requests
    .filter((r) => r.method === method && r.url.endsWith(suffix))
    .map((r) => JSON.parse(r.body!) as Record<string, unknown>)
const SIZE = 3 * 1024 * 1024
let space = ''

async function open(apart = true, assets: string = 'disk', removed: RemovedAttachment[] = []) {
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        d.admin.storageEffective = { mode: 'tenant', target: 'tgt-acme', usable: true }
      },
    },
    entries: (server) => {
      const req = adminOf(server)
      space = (req('POST', '/api/spaces', { name: 'Wiki' }).body as { id: string }).id
      localStorage.setItem('pb.space', space)
      const s = server.data.spaces.find((x) => x.info.id === space)!
      s.removedAttachments.push(...removed)
      if (apart) s.apart = { files: 4, bytes: SIZE }
      else if (assets !== 'disk') s.info.storage = { cache: 'full', assets: assets as never, remote: null }
      return ['/settings/sync']
    },
  })
  await settle(() => card() !== null, 'the sync settings')
}

async function toPlaces() {
  await settle(() => button(tm.card.change) !== undefined, 'the way to change it')
  await click(button(tm.card.change))
  await settle(() => place('own') !== null, 'the places')
}

async function connect() {
  await toPlaces()
  await click(place('own'))
  await settle(() => button(tgd.advanced) !== undefined, 'the guide')
  await click(button(tgd.advanced))
  await settle(() => document.querySelector('input[inputmode="url"]') !== null, 'the form')
  await type(document.querySelector<HTMLInputElement>('input[inputmode="url"]')!, 'https://github.com/kazuhahub/w.git')
  await type(document.querySelector<HTMLInputElement>('input[type="password"]')!, 'x')
  await click(button(t.remote.connect))
}

describe('connecting a space whose attachments are on the server', () => {
  it('says what stays, and sends the word only after that is confirmed', async () => {
    await open()
    await connect()
    await settle(() => notice() !== null, 'the sentence')
    expect(notice()!.textContent).toBe(tm.stay.connect(4, formatBytes(SIZE)))
    const first = sent('PUT', `/api/spaces/${space}/remote`)
    expect(first).toHaveLength(1)
    expect(first[0]).not.toHaveProperty('attachments')
    // Nothing was made of it.
    expect(m!.fx.data.area.remotes[space]?.remote ?? null).toBeNull()
    await click(button(tm.stay.connectConfirm))
    await settle(() => sent('PUT', `/api/spaces/${space}/remote`).length === 2, 'the confirmed request')
    expect(sent('PUT', `/api/spaces/${space}/remote`)[1].attachments).toBe('stay')
    await settle(() => m!.fx.data.area.remotes[space]?.remote !== null, 'the connection')
  })

  it('asks nothing of a space without attachments', async () => {
    await open(false)
    await connect()
    await settle(() => sent('PUT', `/api/spaces/${space}/remote`).length === 1, 'the request')
    expect(notice()).toBeNull()
    expect(sent('PUT', `/api/spaces/${space}/remote`)[0]).not.toHaveProperty('attachments')
  })
})

describe('moving it to the organization', () => {
  const start = () => sent('POST', `/api/spaces/${space}/storage/move`)

  it('says what stays, and moves only once that is confirmed', async () => {
    await open()
    await toPlaces()
    await click(place('tenant'))
    await settle(() => button(tm.change.start) !== undefined, 'the word before it')
    await click(button(tm.change.start))
    await settle(() => notice() !== null, 'the sentence')
    expect(notice()!.textContent).toBe(tm.stay.move(tm.to.tenant, 4, formatBytes(SIZE)))
    expect(start()).toEqual([{ mode: 'tenant' }])
    await click(button(tm.stay.moveConfirm))
    await settle(() => start().length === 2, 'the confirmed request')
    expect(start()[1]).toEqual({ mode: 'tenant', attachments: 'stay' })
  })

  it('asks again after the way back', async () => {
    await open()
    await toPlaces()
    await click(place('tenant'))
    await settle(() => button(tm.change.start) !== undefined, 'the word before it')
    await click(button(tm.change.start))
    await settle(() => notice() !== null, 'the sentence')
    await click(button(tm.change.back))
    await settle(() => place('tenant') !== null, 'the places again')
    await click(place('tenant'))
    await settle(() => button(tm.change.start) !== undefined, 'the word before it')
    expect(notice()).toBeNull()
  })
})

describe('where the attachments are, in the settings', () => {
  const row = () => document.querySelector<HTMLElement>('[data-slot="assets-row"]')

  // Nothing to choose: the row only tells the value, with no window behind it.
  const plain = () => {
    expect(row()!.querySelector('button')).toBeNull()
    expect(row()!.querySelector('svg.lucide-chevron-right')).toBeNull()
    expect(document.querySelector('[data-slot="assets-dialog"]')).toBeNull()
  }

  it('names the server in a plain row', async () => {
    await open()
    await settle(() => row()?.textContent?.includes(ts.assets.where.disk) === true, 'the name of the place')
    expect(row()!.textContent).toBe(ts.assets.title + ts.assets.where.disk)
    plain()
  })

  it('says of a word it does not know only that they are kept apart', async () => {
    await open(false, 'tape')
    await settle(() => row()?.textContent?.includes(ts.assets.where.other) === true, 'the neutral word')
    plain()
  })

  it('shows apart what was removed and can be brought back', async () => {
    const gone = { path: 'assets/p/a.png', bytes: 2048, removedBy: 'Olive', commit: null }
    await open(true, 'disk', [{ ...gone, removedAt: new Date().toISOString() }])
    const removed = () => document.querySelector<HTMLElement>('[data-slot="assets-removed"]')
    await settle(() => removed() !== null, 'the removed ones')
    expect(removed()!.textContent).toContain(ts.assets.removed)
    expect(removed()!.textContent).toContain(ts.assets.notCounted)
    expect(removed()!.textContent).toContain(ts.assets.removedSize(1, formatBytes(2048)))
    await click(removed())
    await settle(() => document.querySelector('[data-testid="removed-dialog"]') !== null, 'the list of them')
  })
})
