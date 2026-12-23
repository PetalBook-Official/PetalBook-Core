// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { adminOf } from '@/api/fixtures/data/scenes'
import { MOVE_SECONDS } from '@/api/fixtures/data/moves'
import { pollMs } from '@/api/manage'
import { t } from '@/i18n'
import { tsg } from '@/i18n/setup'
import { tm } from '@/i18n/moves'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import SettingsRoute from './SettingsRoute'

// The offer in a space's sync settings to move it to where the organization now stores new spaces (docs/api.md, "When
// the mode changes"): the move with its progress, `own` leading to connecting, and the refusals in plain words.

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
const text = () => panel()?.textContent ?? ''
const offer = () => document.querySelector<HTMLElement>('[data-slot="move-offer"]')
const button = (label: string) =>
  [...(offer()?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((b) => b.textContent?.trim() === label)
let space = ''

async function open(
  effective: { mode: 'tenant' | 'server' | 'own'; target: string; usable: boolean } | undefined,
  follow = false,
) {
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        d.admin.storageEffective = effective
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
  await settle(() => panel() !== null && text().includes(t.remote.title), 'the sync settings')
}

describe("a space's offer to move", () => {
  it('is not there while the space is where new ones go', async () => {
    await open(undefined)
    expect(offer()).toBeNull()
    await m!.unmount()
    await open({ mode: 'server', target: '', usable: true })
    expect(offer()).toBeNull()
  })

  it('is not there while the place cannot be used', async () => {
    await open({ mode: 'tenant', target: '', usable: false })
    await new Promise((r) => setTimeout(r, 100))
    expect(offer()).toBeNull()
  })

  it('offers the move, runs it with its steps and the pause told, and then says it is done', async () => {
    await open({ mode: 'tenant', target: 'tgt-acme', usable: true })
    await settle(() => offer() !== null, 'the offer')
    expect(offer()!.textContent).toContain(tm.offer.text(tm.to.tenant))
    expect(offer()!.textContent).toContain(tm.offer.help(tm.where.server, tm.where.tenant))
    await click(button(tm.offer.moveTo(tm.to.tenant)))
    await settle(() => offer()!.querySelector('[data-slot="move-progress"]') !== null, 'the progress')
    expect(m!.requests.find((r) => r.method === 'POST' && r.url === `/api/spaces/${space}/storage/move`)!.body).toBe(
      JSON.stringify({ mode: 'tenant' }),
    )
    await settle(() => offer()!.textContent!.includes(tm.job.moveSteps.history), 'the first step')
    expect(button(tm.offer.moveTo(tm.to.tenant))).toBeUndefined()
    m!.fx.data.admin.storageMoves[space].since = Date.now() - (MOVE_SECONDS * 1000) / 2
    await settle(() => offer()!.textContent!.includes(tm.offer.step(2, 5)), 'step 2 of 5')
    m!.fx.data.admin.storageMoves[space].since = Date.now() - MOVE_SECONDS * 1000 - 1
    await settle(() => offer()!.textContent!.includes(tm.offer.done), 'done')
    expect(m!.fx.data.admin.spaceModes[space]).toEqual({ mode: 'tenant', target: 'tgt-acme' })
    expect(offer()!.querySelector('[data-state="done"]')).not.toBeNull()
  })

  it('follows the move through the space when the person may not read jobs, and ends with it', async () => {
    await open({ mode: 'tenant', target: 'tgt-acme', usable: true })
    await settle(() => offer() !== null, 'the offer')
    m!.fx.fail('GET', '/api/admin/jobs/:id', 403, { code: 'forbidden', message: 'x' })
    await click(button(tm.offer.moveTo(tm.to.tenant)))
    await settle(() => offer()!.querySelector('[data-slot="move-progress"]') !== null, 'the progress')
    await settle(() => offer()!.textContent!.includes(tm.job.moveSteps.history), 'the first step')
    m!.fx.data.admin.storageMoves[space].since = Date.now() - MOVE_SECONDS * 1000 - 1
    await settle(() => offer()!.querySelector('[data-state="done"]') !== null, 'the end, seen in the remote')
    expect(offer()!.textContent).toContain(tm.offer.done)
  })

  it('leads a move to a remote of their own to connecting one, and moves nothing', async () => {
    await open({ mode: 'own', target: '', usable: true })
    await settle(() => offer() !== null, 'the offer')
    await click(button(tm.offer.moveTo(tm.to.own)))
    await settle(() => offer()!.querySelector('[data-slot="move-connect"]') !== null, 'the way on')
    expect(offer()!.querySelector('[data-slot="move-connect"]')!.textContent).toBe(tm.offer.ownNext)
    expect(m!.fx.data.admin.storageMoves[space]).toBeUndefined()
    // The connect form is on the page, below.
    expect(panel()!.textContent).toContain(tsg.remote.title)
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
    it(`says ${code} in plain words and keeps the offer`, async () => {
      await open({ mode: 'tenant', target: 'tgt-acme', usable: true })
      await settle(() => offer() !== null, 'the offer')
      m!.fx.fail('POST', '/api/spaces/:id/storage/move', status, { code, message: 'x', ...extra })
      await click(button(tm.offer.moveTo(tm.to.tenant)))
      await settle(() => offer()!.querySelector('[data-slot="move-error"]') !== null, 'the refusal')
      expect(offer()!.querySelector('[data-slot="move-error"]')!.textContent).toBe(words)
      expect(button(tm.offer.moveTo(tm.to.tenant))).toBeDefined()
    })

  it('shows a move that did not finish as it is, with the space where it was', async () => {
    await open({ mode: 'tenant', target: 'tgt-acme', usable: true })
    await settle(() => offer() !== null, 'the offer')
    await click(button(tm.offer.moveTo(tm.to.tenant)))
    await settle(() => offer()!.querySelector('[data-slot="move-progress"]') !== null, 'the progress')
    const job = m!.fx.data.admin.jobs.find((j) => j.kind === 'storage.move')!
    delete m!.fx.data.admin.storageMoves[space]
    job.state = 'failed'
    job.error = 'the target refused the push'
    await settle(() => offer()!.querySelector('[data-state="failed"]') !== null, 'the failure')
    expect(offer()!.textContent).toContain(tm.offer.failed)
    // What the platform said is not shown.
    expect(offer()!.textContent).not.toContain('the target refused the push')
  })
})
