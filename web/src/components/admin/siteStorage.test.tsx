// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act, useState } from 'react'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { emptySpace } from '@/api/fixtures/data/model'
import { REBUILD_SECONDS, reposToDelete, siteTarget, WAIT_REASONS } from '@/api/fixtures/data/siteStorage'
import type { FixtureServer } from '@/api/fixtures/server'
import type { SiteStorageToDelete, SpaceInfo } from '@/api/types'
import { pollMs } from '@/api/manage'
import { SidebarProvider } from '@/components/ui/sidebar'
import { NewSpaceDialog } from '@/components/layout/NewSpaceDialog'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { tgd } from '@/i18n/guide'
import { tsg } from '@/i18n/setup'
import { tg as tgh } from '@/i18n/github'
import { tm } from '@/i18n/moves'
import { tss } from '@/i18n/siteStorage'
import { tst } from '@/i18n/storageTarget'
import { absoluteTime } from '@/lib/time'
import { moveError } from '@/lib/moveError'
import { addTenant, tenancyOn } from '@/testing/adminScene'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { AdminGate } from './AdminGate'

// The site's storage organization, in the site console under "存储与同步": the target with its state, the earlier ones,
// the checks, removing it, setting it (and what the server refuses), the note on GitHub's terms, and the rebuild of spaces
// from its repositories. And mode `site` wherever storage modes are chosen or shown.

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  pollMs.value = 20
})

let m: FxMounted | undefined
afterEach(async () => {
  toast.dismiss()
  await m?.unmount()
  m = undefined
  pollMs.value = 1000
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)
const text = () => document.body.textContent ?? ''
const slot = (s: string) => document.querySelector<HTMLElement>(`[data-slot="${s}"]`)
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)
const alert = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
const input = () => document.querySelector<HTMLInputElement>('[data-slot="site-storage-target"] form input')!
const rebuildDialog = () => slot('rebuild-dialog')

// With no target the part starts with the guide; most tests use the plain form ("Advanced").
async function open(scene: (d: FixtureServer['data']) => void = () => {}, path = 'site', guide = false) {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts', data: (d) => scene(d) },
    entries: [`/admin/storage/${path}`],
  })
  await settle(() => slot('site-storage-target') !== null, 'the site storage part')
  if (guide || path !== 'site') return
  const advanced = button(tgd.advanced)
  if (advanced) await click(advanced)
}
const withTarget = (d: FixtureServer['data'], extra: Parameters<typeof siteTarget>[2] = {}) => {
  d.admin.siteStorage.target = siteTarget('petalbook-store', 5001, extra)
}

describe("the site's storage organization part", () => {
  it('is a tab of the site console, and not of an organization’s', async () => {
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => void tenancyOn(d) },
      entries: ['/admin/storage/manage'],
    })
    await settle(() => text().includes(tc.tabs.storage.manage), 'the console')
    await settle(() => text().includes(tc.tabs.storage.siteTarget), 'the tab')
    await m.unmount()
    let tenant = ''
    m = await mount(routes, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          tenancyOn(d)
          tenant = addTenant(d, 'acme', 'Acme').id
        },
      },
      entries: () => [`/admin/t/${tenant}/storage/manage`],
    })
    await settle(() => text().includes(tc.tabs.storage.manage), 'the organization console')
    expect(text()).not.toContain(tc.tabs.storage.siteTarget)
  })

  it('guides the first target: make the organization, install the App on it, then give the installation id', async () => {
    await open(undefined, 'site', true)
    const step = () => document.querySelector('li[aria-current="step"]')!
    expect(step().textContent).toContain(tsg.siteStorage.org.title)
    expect(step().querySelector('a[target="_blank"]')).not.toBeNull()
    await click(button(tgd.next))
    expect(step().textContent).toContain(tsg.siteStorage.install.title)
    await click(button(tgd.next))
    expect(step().textContent).toContain(tsg.siteStorage.id.title)
    expect(step().querySelector('[data-slot="site-tos"]')!.textContent).toBe(tss.tos)
    expect(button(tsg.siteStorage.id.action)!.disabled).toBe(true)
    // A button that is off says why.
    expect(step().textContent).toContain(tsg.siteStorage.id.needed)
    await type(step().querySelector('input')!, '5001')
    await click(button(tsg.siteStorage.id.action))
    await settle(() => slot('current-target') !== null, 'the target')
    const put = m!.requests.find((r) => r.method === 'PUT' && r.url === '/api/admin/storage/site-target')!
    expect(JSON.parse(put.body!)).toEqual({ kind: 'github', installation: 5001 })
  })

  it('has none to begin with: says so, shows the note on GitHub’s terms, and asks for the installation id', async () => {
    await open()
    expect(text()).toContain(tss.none)
    expect(slot('site-tos')!.textContent).toBe(tss.tos)
    expect(text()).toContain(tss.installationHelp)
    expect(slot('current-target')).toBeNull()
    expect(slot('site-rebuild')).toBeNull()
    expect(button(tss.save)!.disabled).toBe(true)
  })

  it('shows the target: organization, state, spaces, when it was checked; and the earlier ones', async () => {
    await open((d) => {
      withTarget(d, { spaces: 12 })
      d.admin.siteStorage.old = [siteTarget('earlier-org', 4001, { id: 'old-1', inUse: false, spaces: 2 })]
    })
    const cur = slot('current-target')!
    expect(cur.textContent).toContain('petalbook-store')
    expect(cur.textContent).toContain(tst.states.ok)
    expect(cur.textContent).toContain(tst.spaces(12))
    expect(cur.getAttribute('data-state')).toBe('ok')
    const old = slot('old-targets')!
    expect(old.textContent).toContain('earlier-org')
    expect(old.textContent).toContain(tst.spaces(2))
    expect(text()).toContain(tss.oldHelp)
  })

  describe('the repositories to delete on GitHub', () => {
    const w = tss.toDelete
    const repo = (repositoryId: number, extra: Partial<SiteStorageToDelete> = {}): SiteStorageToDelete => ({
      target: 'site-5001',
      repository: `petalbook-store/notes-${repositoryId}`,
      repositoryId,
      url: `https://github.com/petalbook-store/notes-${repositoryId}`,
      role: 'content',
      space: '01JGONE0001',
      why: 'purged',
      since: '2026-12-23T09:00:00Z',
      emptiedAt: null,
      reason: '',
      nextLook: '2099-12-24T09:00:00Z',
      ...extra,
    })
    const list = (items: SiteStorageToDelete[], extra: Parameters<typeof siteTarget>[2] = {}) =>
      open((d) => {
        withTarget(d, extra)
        d.admin.siteStorage.toDelete = items
      })
    const rows = () => [...document.querySelectorAll<HTMLElement>('[data-slot="to-delete"] > li')]
    const row = (id: number) => document.querySelector<HTMLElement>(`[data-repository="${id}"]`)!

    it('are not spoken of when there are none', async () => {
      await list([])
      expect(slot('to-delete')).toBeNull()
      expect(text()).not.toContain(w.title)
    })

    it('say which each is, that it is deleted by hand, and link to exactly it', async () => {
      await list([
        repo(1),
        repo(2, { emptiedAt: '2026-12-23T10:00:00Z', role: 'assets', why: 'moved_out', since: '2026-12-22T09:00:00Z' }),
      ])
      const link = row(1).querySelector('a')!
      expect(link.getAttribute('href')).toBe('https://github.com/petalbook-store/notes-1')
      expect(link.target).toBe('_blank')
      expect(link.rel).toContain('noopener')
      // Its name says which one, and that it opens elsewhere, without a word of tabs.
      expect(link.textContent).toContain('petalbook-store/notes-1')
      expect(link.textContent).toContain(tgd.newTab)
      expect(link.textContent).not.toMatch(/\btab\b|标签页/i)
      for (const s of [w.byHand, w.states.content, w.why.purged, w.reasons[''], absoluteTime('2099-12-24T09:00:00Z')])
        expect(row(1).textContent).toContain(s)
      expect(row(1).textContent).toMatch(new RegExp(`${w.repositoryId}\\s*1(?!\\d)`))
      for (const s of [
        w.byHand,
        w.states.emptied,
        w.why.moved_out,
        w.roles.assets,
        absoluteTime('2026-12-23T10:00:00Z'),
        absoluteTime('2026-12-22T09:00:00Z'),
      ])
        expect(row(2).textContent).toContain(s)
      expect(row(2).textContent).not.toContain(w.reasons[''])
    })

    it.each(WAIT_REASONS)('give the reason in words: %s', async (reason) => {
      await list([repo(1, { reason })])
      expect(w.reasons[reason]).toBeTruthy()
      expect(row(1).textContent).toContain(w.reasons[reason])
      if (reason) expect(row(1).textContent).not.toMatch(new RegExp(`\\b${reason}\\b(?! )`))
      expect(row(1).textContent).toContain(reason === 'changed' ? w.states.changed : w.states.content)
    })

    // One that may hold what somebody needs does not begin by telling to delete it.
    it.each(WAIT_REASONS)('ask to confirm first where the content may be needed: %s', async (reason) => {
      await list([repo(1, { reason })])
      const confirm = ['in_use', 'not_ours', 'other_space'].includes(reason)
      const said = row(1).textContent!
      expect(w.confirmFirst).toBeTruthy()
      expect(said.includes(w.confirmFirst)).toBe(confirm)
      expect(said.includes(w.byHand)).toBe(!confirm)
      if (confirm) expect(said.indexOf(w.confirmFirst)).toBeLessThan(said.indexOf(w.reasons[reason]))
    })

    it('say what is new in one that was emptied, and nothing raw for a reason not known here', async () => {
      await list([
        repo(1, { emptiedAt: '2026-12-23T10:00:00Z', reason: 'changed' }),
        repo(2, { reason: 'a_later_reason' }),
        repo(3, { emptiedAt: '2026-12-23T10:00:00Z', reason: 'unavailable' }),
      ])
      expect(row(1).textContent).toContain(w.states.changed)
      expect(row(1).textContent).not.toContain(w.states.emptied)
      expect(row(2).textContent).toContain(w.reasons.other)
      expect(text()).not.toContain('a_later_reason')
      // What was emptied is, also when GitHub failed at a later look.
      expect(row(3).textContent).toContain(w.states.emptied)
      expect(row(3).textContent).toContain(w.reasons.unavailable)
    })

    it('are looked at in the next round when they are due, and have no link without an address', async () => {
      await list([repo(1, { nextLook: '2020-01-01T00:00:00Z', url: '' })])
      expect(row(1).textContent).toContain(w.nextRound)
      expect(row(1).querySelector('a')).toBeNull()
      expect(row(1).textContent).toContain(w.noAddress)
    })

    it.each([
      ['http', 'http://github.com/petalbook-store/notes-1'],
      ['javascript', 'javascript:alert(1)'],
      ['data', 'data:text/html,x'],
      ['protocol-relative', '//github.com/petalbook-store/notes-1'],
      ['with a name and password', 'https://github.com@example.com/notes-1'],
      ['with a space', 'https://github.com/petalbook-store/notes 1'],
      ['no host', 'https://'],
      ['no slashes', 'https:github.com/petalbook-store/notes-1'],
      ['no address', 'petalbook-store/notes-1/'],
    ])('show an address that is not a proper https one as text: %s', async (_, url) => {
      await list([repo(1, { url })])
      expect(row(1).querySelector('a')).toBeNull()
      expect(row(1).querySelector('[data-slot="plain-address"]')!.textContent).toBe(url)
      expect(row(1).textContent).toContain(w.plainAddress)
    })

    it.each([1, 3])('are each shown when there are %i, with no search', async (n) => {
      await list(reposToDelete(n, Date.now()))
      expect(rows()).toHaveLength(n)
      expect(text()).toContain(w.count(n, n === 1 ? 0 : 1))
      // One alone has no order, and its own badge says whether it is emptied.
      expect(w.count(1, 0)).toMatch(/^(共 1 个仓库。|1 repository\.)$/)
      expect(document.querySelector(`input[aria-label="${w.search}"]`)).toBeNull()
      expect(button(t.longList.showMore(20))).toBeUndefined()
    })

    it('have no line around or between them', async () => {
      await list([repo(1), repo(2)])
      expect(slot('to-delete')!.className).not.toMatch(/divide|border/)
      for (const r of rows()) expect(r.className).not.toMatch(/border/)
    })

    it('are drawn ten of a hundred, those with content first and then the oldest, and any is found', async () => {
      const all = reposToDelete(100, Date.now())
      await list([...all].reverse())
      expect(rows()).toHaveLength(10)
      expect(text()).toContain(w.count(100, all.filter((r) => r.emptiedAt).length))
      const waiting = all.filter((r) => !r.emptiedAt).map((r) => String(r.repositoryId))
      expect(rows().map((r) => r.dataset.repository)).toEqual(waiting.slice(0, 10))
      await click(button(t.longList.showMore(20)))
      expect(rows()).toHaveLength(30)
      const search = document.querySelector<HTMLInputElement>(`input[aria-label="${w.search}"]`)!
      await type(search, String(all[98].repositoryId))
      expect(rows().map((r) => r.dataset.repository)).toEqual([String(all[98].repositoryId)])
      await type(search, all[50].repository)
      expect(rows()).toHaveLength(1)
    })

    it('are looked at now with the target’s own check, which says how many are left', async () => {
      await list([repo(1), repo(2)])
      m!.fx.data.admin.siteStorage.toDelete = [repo(2)]
      await click(button(w.checkNow))
      await settle(() => rows().length === 1, 'the entry gone')
      expect(m!.requests.filter((r) => r.method === 'POST').map((r) => r.url)).toContain(
        '/api/admin/storage/site-target/check',
      )
      await settle(() => text().includes(w.checked(1)), 'what is left')
      m!.fx.fail(
        'POST',
        '/api/admin/storage/site-target/check',
        429,
        { code: 'rate_limited', message: 'x' },
        { times: 1 },
      )
      await click(button(w.checkNow))
      await settle(() => text().includes(tst.tooSoon), 'the refusal')
      m!.fx.data.admin.siteStorage.toDelete = []
      await click(button(w.checkNow))
      await settle(() => slot('to-delete') === null, 'the list gone')
      // The button went with the list: the keyboard goes on at the target's own check.
      expect(document.activeElement).toBe(button(tst.check))
    })

    it('offer no check while the site has no target', async () => {
      await open((d) => void (d.admin.siteStorage.toDelete = [repo(1)]))
      expect(row(1)).not.toBeNull()
      expect(button(w.checkNow)).toBeUndefined()
    })
  })

  it('lists what failed creations and moves left in the site’s organization, ten at a time', async () => {
    await open((d) =>
      withTarget(d, {
        leftovers: Array.from({ length: 12 }, (_, i) => ({
          fullName: `petalbook-store/half-${i}`,
          role: 'content',
          created: '2026-12-23T08:00:00Z',
          byHand: i === 0,
        })),
      }),
    )
    const items = [...slot('target-leftovers')!.querySelectorAll('li')]
    expect(items).toHaveLength(10)
    expect(items[0].textContent).toContain('petalbook-store/half-0')
    expect(items[0].textContent).toContain(tst.leftoverByHand)
    expect(items[1].textContent).toContain(tst.leftoverAgain)
  })

  it('says why a broken target is broken, and offers no rebuild from it', async () => {
    await open((d) => withTarget(d, { state: 'broken', reason: 'not_installed' }))
    expect(slot('current-target')!.textContent).toContain(tss.notInstalled)
    expect(slot('current-target')!.getAttribute('data-state')).toBe('broken')
    expect(slot('site-rebuild')).toBeNull()
  })

  it('checks the target again', async () => {
    await open((d) => withTarget(d, { checkedAt: null }))
    expect(slot('current-target')!.textContent).toContain(tst.neverChecked)
    await click(button(tst.check))
    await settle(() => !slot('current-target')!.textContent!.includes(tst.neverChecked), 'the check time')
    expect(m!.requests.some((r) => r.method === 'POST' && r.url === '/api/admin/storage/site-target/check')).toBe(true)
  })

  it('removes a target no space is on', async () => {
    await open((d) => withTarget(d))
    await click(button(tst.remove))
    await settle(() => alert() !== null, 'the dialog')
    expect(alert()!.textContent).toContain(tss.removeBody)
    await click(button(tst.removeConfirm, alert()!))
    await settle(() => slot('current-target') === null, 'the target gone')
    expect(text()).toContain(tss.none)
    expect(m!.fx.data.admin.siteStorage.target).toBeNull()
  })

  it('refuses to remove a target with spaces on it (409), and shows how many the server counts', async () => {
    await open((d) => withTarget(d, { spaces: 3 }))
    await click(button(tst.remove))
    await settle(() => alert() !== null, 'the dialog')
    expect(alert()!.textContent).toContain(tss.removeInUse(3))
    // More spaces were put there (the recycle bin's among them) since the page was read.
    m!.fx.data.admin.siteStorage.target!.spaces = 5
    await click(button(tst.removeConfirm, alert()!))
    await settle(() => alert()!.textContent!.includes(tss.removeInUse(5)), 'the count of the 409')
    expect(alert()!.textContent).toContain(tss.removeFailed)
    expect(m!.fx.data.admin.siteStorage.target).not.toBeNull()
  })

  it('sets an installation nobody holds: the id goes to the server, which claims it', async () => {
    await open()
    await type(input(), '5001')
    await click(button(tss.save))
    await settle(() => slot('current-target') !== null, 'the target')
    expect(slot('current-target')!.textContent).toContain('org-5001')
    const put = m!.requests.find((r) => r.method === 'PUT' && r.url === '/api/admin/storage/site-target')!
    expect(JSON.parse(put.body!)).toEqual({ kind: 'github', installation: 5001 })
    expect(slot('site-rebuild')).not.toBeNull()
  })

  it('changes to another installation, and keeps the old target while spaces are on it', async () => {
    await open((d) => withTarget(d, { spaces: 4 }))
    await type(input(), '5002')
    expect(button(tss.change)).toBeDefined()
    await click(button(tss.change))
    await settle(() => slot('current-target')!.textContent!.includes('org-5002'), 'the new target')
    expect(slot('old-targets')!.textContent).toContain('petalbook-store')
  })

  it('says in plain words that an installation a tenant or a person holds is refused', async () => {
    await open()
    await type(input(), '7001')
    await click(button(tss.save))
    await settle(() => text().includes(tss.errors.not_site), 'the refusal')
    expect(text()).toContain(tss.saveFailed)
    expect(slot('current-target')).toBeNull()
  })

  it('says in plain words that an installation on a user account is refused', async () => {
    await open()
    await type(input(), '7002')
    await click(button(tss.save))
    await settle(() => text().includes(tss.errors.not_organization), 'the refusal')
  })

  it('does not send something that is not an installation id', async () => {
    await open()
    await type(input(), 'abc')
    expect(text()).toContain(tss.installationInvalid)
    expect(button(tss.save)!.disabled).toBe(true)
  })

  describe('the rebuild', () => {
    const jobAt = () => Object.values(m!.fx.data.admin.siteStorage.rebuilds)[0]
    it('asks for the confirmation, starts the job, shows its progress and then what it made', async () => {
      await open((d) => {
        withTarget(d)
        d.admin.siteStorage.failed = [
          { id: 'petalbook-store/broken-one', error: 'raw words' },
          ...['unreadable', 'invalid', 'duplicate', 'no_space', 'leftover', 'a_later_code'].map((code) => ({
            id: `petalbook-store/${code.replace(/_/g, '-')}`,
            error: 'raw words',
            code,
          })),
        ]
      })
      await click(button(tss.rebuild.button))
      await settle(() => rebuildDialog()?.querySelector('[data-slot="plan-line"]') != null, 'the plan')
      const confirm = m!.requests.find((r) => r.method === 'POST' && r.url === '/api/admin/confirm')!
      expect(JSON.parse(confirm.body!)).toEqual({ action: 'rebuild_site' })
      expect(rebuildDialog()!.textContent).toContain(tss.rebuild.planLine('petalbook-store', 5001))
      // The count is typed, as in the other confirmations.
      expect(button(tss.rebuild.start)!.disabled).toBe(true)
      await type(rebuildDialog()!.querySelector('input')!, '1')
      await click(button(tss.rebuild.start))
      await settle(() => slot('rebuild-job') !== null, 'the job')
      const start = m!.requests.find((r) => r.method === 'POST' && r.url === '/api/admin/storage/site-target/rebuild')!
      expect(JSON.parse(start.body!).confirm).toMatch(/^c_/)
      expect(rebuildDialog()).toBeNull()
      await settle(() => slot('rebuild-job')!.querySelector('[role="progressbar"]') !== null, 'the progress')
      expect(slot('rebuild-result')).toBeNull()
      // The job runs its time on the mock clock.
      jobAt().since = Date.now() - (REBUILD_SECONDS * 1000) / 2
      await settle(
        () => slot('rebuild-job')!.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow') === '2',
        'half way',
      )
      jobAt().since = Date.now() - REBUILD_SECONDS * 1000 - 1
      await settle(() => slot('rebuild-made') !== null, 'the made list')
      const made = [...slot('rebuild-made')!.querySelectorAll('li')]
      expect(made).toHaveLength(2)
      expect(made[0].textContent).toContain('Field notes')
      expect(made[0].textContent).toContain('01JTENANT01')
      expect(made[0].textContent).toContain('petalbook-store/acme-field-notes')
      expect(made[0].textContent).toContain('petalbook-store/acme-field-notes-assets')
      expect(made[0].querySelector('[data-slot="rebuild-wanted"]')).toBeNull()
      // A space whose tenant was gone says which one its repository wanted.
      expect(made[1].querySelector('[data-slot="rebuild-wanted"]')!.textContent).toBe(tss.rebuild.wanted('01JGONE0001'))
      expect(slot('rebuild-known')!.textContent).toBe(tss.rebuild.known(3))
      expect(slot('rebuild-failed')!.textContent).toContain('petalbook-store/broken-one')
      for (const said of Object.values(tss.rebuild.failed)) expect(slot('rebuild-failed')!.textContent).toContain(said)
      expect(slot('rebuild-failed')!.textContent).not.toContain('raw words')
      expect(slot('rebuild-failed')!.textContent).not.toContain('a_later_code')
      expect(text()).toContain(tss.rebuild.madeTitle(2))
    })

    it('says in words that a rebuild was stopped for good: the state the server sends', async () => {
      await open((d) => withTarget(d))
      await click(button(tss.rebuild.button))
      await settle(() => rebuildDialog()?.querySelector('[data-slot="plan-line"]') != null, 'the plan')
      await type(rebuildDialog()!.querySelector('input')!, '1')
      await click(button(tss.rebuild.start))
      await settle(() => jobAt() !== undefined, 'the job')
      // The job ends in the server's state 'cancelled', not by running its time.
      const [id] = Object.keys(m!.fx.data.admin.siteStorage.rebuilds)
      m!.fx.data.admin.jobs.find((j) => j.id === id)!.state = 'cancelled'
      delete m!.fx.data.admin.siteStorage.rebuilds[id]
      await settle(() => slot('rebuild-job')?.getAttribute('data-state') === 'cancelled', 'the stopped job')
      const said = (tss.rebuild.states as Record<string, string>)['cancelled']
      expect(said).toBeTruthy()
      expect(slot('rebuild-job')!.querySelector('[role="status"]')!.textContent).toBe(said)
    })

    it('says so when there was nothing to make again', async () => {
      await open((d) => {
        withTarget(d)
        d.admin.siteStorage.result = { made: [], known: 7 }
      })
      await click(button(tss.rebuild.button))
      await settle(() => rebuildDialog()?.querySelector('[data-slot="plan-line"]') != null, 'the plan')
      await type(rebuildDialog()!.querySelector('input')!, '1')
      await click(button(tss.rebuild.start))
      await settle(() => jobAt() !== undefined, 'the job')
      jobAt().since = Date.now() - REBUILD_SECONDS * 1000 - 1
      await settle(() => slot('rebuild-none') !== null, 'the result')
      expect(slot('rebuild-known')!.textContent).toBe(tss.rebuild.known(7))
    })

    it('does not start with a confirmation that went stale', async () => {
      await open((d) => withTarget(d))
      await click(button(tss.rebuild.button))
      await settle(() => rebuildDialog()?.querySelector('[data-slot="plan-line"]') != null, 'the plan')
      m!.fx.reply(
        'POST',
        '/api/admin/storage/site-target/rebuild',
        { error: 'confirm_stale', message: 'changed' },
        {
          status: 409,
        },
      )
      await type(rebuildDialog()!.querySelector('input')!, '1')
      await click(button(tss.rebuild.start))
      await settle(() => slot('stale') !== null, 'the stale note')
      expect(button(tss.rebuild.start)!.disabled).toBe(true)
    })
  })
})

describe('mode site', () => {
  function Harness({ onCreated }: { onCreated: (s: SpaceInfo) => void }) {
    const [open, setOpen] = useState(true)
    return <NewSpaceDialog open={open} onOpenChange={setOpen} onCreated={onCreated} />
  }
  async function openNewSpace(scene: (d: FixtureServer['data']) => void = () => {}) {
    const created: SpaceInfo[] = []
    m = await mount(<Harness onCreated={(s) => created.push(s)} />, {
      signIn: true,
      fixtures: { mode: 'accounts', data: scene },
      entries: ['/'],
    })
    await settle(() => document.querySelector('[role="dialog"]') !== null, 'the dialog')
    return created
  }
  const radio = (label: string) =>
    [...document.querySelectorAll('label')]
      .find((l) => l.textContent?.includes(label))
      ?.querySelector<HTMLInputElement>('input[type="radio"]')

  it('is a place to make a space while the site has a target that works', async () => {
    const created = await openNewSpace((d) => withTarget(d))
    await settle(() => radio(tgh.newSpace.whereSite) != null, 'the site choice')
    await click(radio(tgh.newSpace.whereSite))
    const field = document.querySelector<HTMLInputElement>('input[autocomplete="off"]')!
    await type(field, '站点里的空间')
    await click(button(t.spaces.create))
    await settle(() => created.length === 1, 'the space')
    const post = m!.requests.find((r) => r.method === 'POST' && r.url === '/api/spaces')!
    expect(JSON.parse(post.body!).storage).toEqual({ mode: 'site' })
  })

  // The dialog has read the settings: the mock has answered /api/settings and the places are drawn.
  const loaded = async () => {
    await settle(() => m!.requests.some((r) => r.url === '/api/settings'), 'the settings')
    await settle(() => document.querySelector('input[autocomplete="off"]') !== null, 'the form')
    await act(async () => new Promise((r) => setTimeout(r, 100)))
  }

  it('is left out while the settings say it is missing (no target, or a broken one)', async () => {
    await openNewSpace()
    await loaded()
    expect(document.body.textContent).not.toContain(tgh.newSpace.whereSite)
    await m!.unmount()
    await openNewSpace((d) => withTarget(d, { state: 'broken', reason: 'suspended' }))
    await loaded()
    expect(document.body.textContent).not.toContain(tgh.newSpace.whereSite)
  })

  it('is named “站点存储” where the moves name places', () => {
    expect(tm.to.site).toBe('站点存储')
    expect(tm.where.site).toBeTruthy()
  })

  it('has a message for no_site_storage, in the moves and in the answer to a new space', async () => {
    const err = new ApiError(409, 'no_site_storage', 'x')
    expect(moveError(err)).toBe(tm.errors.no_site_storage)
    expect(tm.errors.no_site_storage).toBeTruthy()
    // The mock answers a space made in `site` while the site has no target as the server does.
    await openNewSpace()
    const res = await fetch('/api/spaces', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'x', storage: { mode: 'site' } }),
    })
    expect(res.status).toBe(409)
    expect(((await res.json()) as { error: string }).error).toBe('no_site_storage')
  })
})

describe('mode site in the moves', () => {
  it('lists the spaces that are not in the site’s storage, and moves one there', async () => {
    let tenant = ''
    m = await mount(routes, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          tenancyOn(d)
          tenant = addTenant(d, 'acme', 'Acme').id
          withTarget(d)
          d.admin.storageEffective = { mode: 'site', target: 'site-5001', usable: true }
          const s = emptySpace({ id: '01STSPACE1', name: '读书笔记' })
          s.tenant = tenant
          d.spaces.push(s)
        },
      },
      entries: () => [`/admin/t/${tenant}/storage/moves`],
    })
    await settle(() => slot('tenant-storage-moves') !== null, 'the moves part')
    await settle(() => document.querySelectorAll('[data-slot="move-row"]').length === 1, 'the space')
    expect(slot('moves-effective')!.textContent).toBe(tm.effective(tm.where.site))
    const row = document.querySelector<HTMLElement>('[data-slot="move-row"]')!
    expect(row.textContent).toContain(tm.row(tm.to.server, tm.to.site))
    await click(button(tm.move, row))
    await settle(() => m!.fx.data.admin.storageMoves['01STSPACE1'] !== undefined, 'the move')
    const post = m!.requests.find((r) => r.method === 'POST' && r.url === '/api/spaces/01STSPACE1/storage/move')!
    expect(JSON.parse(post.body!)).toEqual({ mode: 'site' })
  })

  it('labels the tab of the part in Chinese', () => {
    expect(tc.tabs.storage.siteTarget).toBe('站点存储组织')
  })
})
