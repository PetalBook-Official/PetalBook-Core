// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { adminOf } from '@/api/fixtures/data/scenes'
import { MOVE_SECONDS } from '@/api/fixtures/data/moves'
import type { FixtureServer } from '@/api/fixtures/server'
import { t } from '@/i18n'
import { pollMs } from '@/api/manage'
import { tm } from '@/i18n/moves'
import { dayText } from '@/lib/dayText'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// Moving a space from its settings (docs/api.md, "When the mode changes"): the places that are offered, the move with its
// progress, and the refusals in plain words.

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
const panel = () => document.querySelector<HTMLElement>('[data-slot="settings-dialog"]')
const card = () => document.querySelector<HTMLElement>('[data-slot="storage-card"]')
const line = () => card()?.querySelector('[data-slot="storage-line"]')?.textContent
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)
const place = (mode: string) => document.querySelector<HTMLElement>(`[data-place="${mode}"]`)
const places = () => [...document.querySelectorAll<HTMLElement>('[data-place]')].map((p) => p.dataset.place)
async function change() {
  await settle(() => button(tm.card.change) !== undefined, 'the way to change it')
  await click(button(tm.card.change))
  await settle(() => places().length > 0, 'the places')
}
async function moveIt() {
  await change()
  await click(place('tenant'))
  await settle(() => button(tm.change.start) !== undefined, 'the word before it')
  await click(button(tm.change.start))
}
let space = ''

async function open(
  effective: { mode: 'tenant' | 'server' | 'own'; target: string; usable: boolean } | undefined,
  follow = false,
  rules?: FixtureServer['data']['admin']['storageRules'],
) {
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        d.admin.storageEffective = effective
        d.admin.storageRules = rules
      },
    },
    entries: (server) => {
      const req = adminOf(server)
      space = (req('POST', '/api/spaces', { name: 'Wiki' }).body as { id: string }).id
      localStorage.setItem('pb.space', space)
      if (follow)
        req('PUT', `/api/spaces/${space}/remote`, {
          url: 'https://github.com/kazuhahub/wiki.git',
          credential: { type: 'token', token: 'x' },
        })
      return ['/settings/sync']
    },
  })
  await settle(() => panel() !== null && card() !== null, 'the sync settings')
}

describe("a space's offer to move", () => {
  it('has no other place for it where there is only the server and a repository', async () => {
    await open(undefined)
    expect(line()).toBe(tm.card.now.server)
    await change()
    expect(places()).toEqual(['own'])
  })

  it('leaves out a place that cannot be used', async () => {
    await open({ mode: 'tenant', target: '', usable: false })
    await change()
    expect(places()).toEqual(['own'])
  })

  it.each([
    ['suggest', ['own', 'tenant'], true],
    ['new', ['own', 'tenant'], true],
    ['all', ['own', 'tenant'], true],
    ['off', ['tenant', 'own'], false],
    [undefined, ['own', 'tenant'], true],
  ] as const)('orders the places by the level %s', async (level, order, recommended) => {
    await open({ mode: 'tenant', target: 'tgt-acme', usable: true }, false, { level })
    await change()
    await settle(() => places().length === 2, 'both places')
    expect(places()).toEqual(order)
    expect(place('own')!.textContent!.includes(tm.change.recommended)).toBe(recommended)
    expect(place('tenant')!.textContent).not.toContain(tm.change.recommended)
  })

  it.each([
    [24, true],
    [0, false],
    [undefined, false],
  ])('names the wait after a move of %s hours, or nothing', async (cooldownHours, said) => {
    await open({ mode: 'tenant', target: 'tgt-acme', usable: true }, false, { cooldownHours })
    await change()
    await click(place('tenant'))
    await settle(() => button(tm.change.start) !== undefined, 'the word before it')
    const words = document.querySelector('[data-slot="change-confirm"]')!.textContent
    expect(words).toBe(tm.change.keeps.server + (said ? tm.change.cooldown(24) : ''))
  })

  it('names the saved token without a user name it does not have', async () => {
    expect(t.remote.tokenOf('')).not.toMatch(/ ，|用户名|username/)
    expect(t.remote.tokenOf('git')).toContain('git')
  })

  it('offers the move, runs it with its steps, and then says when it was done', async () => {
    await open({ mode: 'tenant', target: 'tgt-acme', usable: true })
    await change()
    expect(places()).toEqual(['own', 'tenant'])
    await click(place('tenant'))
    await settle(() => button(tm.change.start) !== undefined, 'the word before it')
    await click(button(tm.change.start))
    await settle(() => card()!.querySelector('[data-slot="move-progress"]') !== null, 'the progress')
    expect(m!.requests.find((r) => r.method === 'POST' && r.url === `/api/spaces/${space}/storage/move`)!.body).toBe(
      JSON.stringify({ mode: 'tenant' }),
    )
    await settle(() => button(tm.change.start) === undefined, 'the dialog closed')
    expect(card()!.textContent).toContain(tm.card.movingTo(tm.to.tenant))
    expect(line()).toBe(tm.card.leave)
    expect(button(tm.card.change)).toBeUndefined()
    m!.fx.data.admin.storageMoves[space].since = Date.now() - (MOVE_SECONDS * 1000) / 2
    await settle(() => card()!.textContent!.includes(tm.card.step(3, 5)), 'step 3 of 5')
    m!.fx.data.admin.storageMoves[space].since = Date.now() - MOVE_SECONDS * 1000 - 1
    await settle(() => card()!.dataset.kind === 'place', 'done')
    expect(m!.fx.data.admin.spaceModes[space]).toEqual({ mode: 'tenant', target: 'tgt-acme' })
    await settle(() => card()!.textContent!.includes(tm.places.tenant), 'the new place')
    // Within the cooldown there is nothing to press but the repository's own dialog.
    expect(button(tm.card.change)).toBeUndefined()
    expect(line()).toContain(dayText(m!.fx.data.admin.jobs.find((j) => j.kind === 'storage.move')!.updated))
  })

  it('follows the move through the space when the person may not read jobs, and ends with it', async () => {
    await open({ mode: 'tenant', target: 'tgt-acme', usable: true })
    m!.fx.fail('GET', '/api/admin/jobs/:id', 403, { code: 'forbidden', message: 'x' })
    await moveIt()
    await settle(() => card()!.dataset.kind === 'moving', 'the move')
    m!.fx.data.admin.storageMoves[space].since = Date.now() - MOVE_SECONDS * 1000 - 1
    await settle(() => card()!.dataset.kind === 'place', 'the end, seen in the remote')
  })

  it('has a repository of their own connected, and moves nothing', async () => {
    await open({ mode: 'own', target: '', usable: true })
    await change()
    await click(place('own'))
    await settle(() => document.querySelector('[data-slot="change-own"]') !== null, 'the way on')
    expect(m!.fx.data.admin.storageMoves[space]).toBeUndefined()
  })

  const refusals: [string, number, Record<string, unknown>, string][] = [
    ['no_storage_target', 409, {}, tm.errors.no_storage_target],
    ['setting_restricted', 409, {}, tm.errors.setting_restricted],
    ['space_full', 507, {}, tm.errors.space_full],
    ['quota_exceeded', 409, { quota: 'bytes' }, tm.errors.quota_exceeded],
    ['busy', 409, { message: 'it is being moved' }, tm.errors.busy('it is being moved')],
    [
      'conflict',
      409,
      { message: 'it is stored on the server already' },
      tm.errors.conflict('it is stored on the server already'),
    ],
    ['forbidden', 403, {}, tm.errors.forbidden],
    ['not_found', 404, {}, tm.errors.not_found],
  ]
  for (const [code, status, extra, words] of refusals)
    it(`says ${code} in plain words and keeps the dialog`, async () => {
      await open({ mode: 'tenant', target: 'tgt-acme', usable: true })
      m!.fx.fail('POST', '/api/spaces/:id/storage/move', status, { code, message: 'x', ...extra })
      await moveIt()
      const said = () => document.querySelector('[data-slot="change-confirm"]')?.textContent ?? ''
      await settle(() => said().includes(words), 'the refusal')
      expect(button(tm.change.start)).toBeDefined()
    })

  it('shows a move that did not finish as it is, with the space where it was', async () => {
    await open({ mode: 'tenant', target: 'tgt-acme', usable: true })
    await moveIt()
    await settle(() => card()!.dataset.kind === 'moving', 'the move')
    const job = m!.fx.data.admin.jobs.find((j) => j.kind === 'storage.move')!
    delete m!.fx.data.admin.storageMoves[space]
    job.state = 'failed'
    job.error = 'the target refused the push'
    await settle(() => card()!.dataset.kind === 'failed', 'the failure')
    expect(card()!.textContent).toContain(tm.card.moveFailedTo(tm.to.tenant))
    expect(line()).toBe(tm.card.still(tm.to.server))
    // What the platform said is not shown.
    expect(card()!.textContent).not.toContain('the target refused the push')
  })
})
