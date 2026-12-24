import { describe, expect, it } from 'vitest'
import { announcement, noConditions, seedCrowd, sentAnnouncement, type AnnouncementRec } from './data/announcements'
import { compareVersions } from '@/lib/versions'
import { createFixtureServer } from './server'

// What the made-up server decides about announcements (docs/api.md, "Announcements"): the pages are built against it.

const A = '/api/admin/announcements'
const below = (platform: 'ios' | 'android', version: string) => ({ platform, from: '', below: version })
const DAY = 86_400_000

function scene(...list: AnnouncementRec[]) {
  const fx = createFixtureServer({ mode: 'accounts', signedIn: true })
  fx.data.announcements.push(...list)
  const get = (path: string, client = '') =>
    fx.handle('GET', path, undefined, new Headers(client ? { 'PetalBook-Client': client } : {}))
  const bars = (client = '') =>
    ((get('/api/notifications/unread', client).body as { bars?: { id: string }[] }).bars ?? []).map((b) => b.id)
  return { fx, get, bars }
}
const sent = (patch: Partial<AnnouncementRec>, id = 'an_01A') => ({
  ...sentAnnouncement(id, 'warning', ['更新', '请更新。'], ['Update', 'Please.']),
  ...patch,
})
const phone = (version: string, platform = 'android') => `${platform}/${version} (os ${platform}; bridge 1; web dev)`

describe('the conditions of an announcement', () => {
  it('are decided for each device at each request', () => {
    const conditions = { ...noConditions(), platforms: [below('android', '1.4.0'), below('ios', '1.4.0')] }
    const { get, bars } = scene(sent({ conditions }))
    for (const [client, shown] of [
      [phone('1.3.9'), true],
      [phone('1.4.0-rc.1'), true],
      [phone('1.4.0'), false],
      [phone('1.10.0'), false],
      [phone('1.3', 'ios'), true],
      [phone('unknown'), false],
      ['desktop/1.0.0 (os windows; bridge 1; web dev)', false],
      ['web/dev (os android; web dev)', false],
      ['', false],
    ] as const) {
      expect(bars(client), client).toEqual(shown ? ['an_01A'] : [])
      expect(get('/api/announcements/an_01A?peek=1', client).status, client).toBe(shown ? 200 : 404)
    }
  })

  it('join different kinds with AND, and those that cannot be read are met by nobody', () => {
    const conditions = {
      platforms: [{ platform: 'web' as const, from: '', below: '' }],
      role: '' as const,
      langs: ['zh-CN'],
    }
    const { fx, bars } = scene(sent({ conditions }))
    const web = 'web/dev (os linux; web dev)'
    fx.data.auth.users[0].lang = 'zh-TW'
    expect(bars(web)).toEqual(['an_01A'])
    fx.data.auth.users[0].lang = 'en-GB'
    expect(bars(web)).toEqual([])
    fx.data.announcements[0].conditions = null
    expect(bars(web)).toEqual([])
    fx.data.announcements[0].conditions = { ...noConditions(), role: 'org_admin' }
    expect(bars(web)).toEqual([])
  })

  it('are refused when they are none, and stay when a save leaves them out', () => {
    const conditions = { ...noConditions(), langs: ['en-US'] }
    const texts = { 'en-US': { title: 'T', body: 'B' } }
    const { fx } = scene(announcement({ id: 'an_01D', conditions, texts }))
    const save = (more: object) => fx.call('PUT', `${A}/an_01D`, { kind: 'warning', lang: 'en-US', texts, ...more })
    expect(save({ rev: 1 }).body.conditions).toEqual(conditions)
    for (const bad of [null, { plan: 'x' }, { platforms: [{ platform: 'web', below: '1' }] }, { langs: ['zh-TW'] }])
      expect(save({ rev: 2, conditions: bad }).status, JSON.stringify(bad)).toBe(400)
    const never = { platforms: [{ platform: 'ios', from: '1.10', below: '1.9' }] }
    expect(save({ rev: 2, conditions: never }).status).toBe(200)
    const confirm = fx.call('POST', '/api/admin/confirm', {
      action: 'send_announcement',
      announcement: 'an_01D',
      rev: 3,
    })
    expect(confirm.body.problems).toMatchObject([{ lang: '', code: 'conditions' }])
  })

  it('are counted: the versions in use, the people and the devices, the same as before sending', () => {
    const { fx } = scene(announcement({ id: 'an_01D', kind: 'urgent', texts: { 'en-US': { title: 'T', body: 'B' } } }))
    seedCrowd(fx.data.announcing)
    const { platforms } = fx.call('GET', `${A}/devices`).body
    const android = platforms.find((p: any) => p.platform === 'android')
    expect(android.versions.map((v: any) => v.version)).toEqual(['1.4.0', '1.3.2', '1.3.0', '1.2.5'])
    expect(android.versions[0].devices + android.versions[0].older + android.unknown).toBe(android.devices)
    const conditions = { ...noConditions(), platforms: [below('android', '1.4.0')] }
    const count = fx.call('POST', `${A}/audience`, { conditions }).body
    expect(count).toMatchObject({ devices: android.versions[0].older, estimate: true })
    expect(count.people).toBeLessThan(count.everyone)
    const ask = (rev: number) =>
      fx.call('POST', '/api/admin/confirm', { action: 'send_announcement', announcement: 'an_01D', rev }).body.plan[0]
    expect(ask(1)).toMatchObject({ people: count.everyone, typeCount: true })
    fx.call('PUT', `${A}/an_01D`, { kind: 'urgent', conditions, rev: 1 })
    expect(ask(2)).toMatchObject({ people: count.people, devices: count.devices, typeCount: false })
  })

  it('compares versions as the server does', () => {
    const order = ['1.2.0-1', '1.2.0-2', '1.2.0-10', '1.2.0-beta', '1.2.0-beta.1', '1.2.0', '1.2.1', '1.10', '2']
    for (let i = 1; i < order.length; i++) expect(compareVersions(order[i - 1], order[i]), order[i]).toBe(-1)
    expect(compareVersions('1.2', '1.2.0+7')).toBe(0)
  })
})

describe('the administration of announcements', () => {
  it('shows a draft to its writer alone, whatever its conditions, until it is closed or replaced', () => {
    const conditions = { ...noConditions(), platforms: [below('ios', '1.0')] }
    const texts = { 'en-US': { title: 'T', body: 'B' } }
    const { fx, get, bars } = scene(announcement({ id: 'an_01D', kind: 'warning', conditions, texts }))
    const show = () => fx.call('POST', `${A}/an_01D/show-me`, { rev: 1 }).body.id as string
    const first = show()
    const second = show()
    expect(bars()).toEqual([second])
    expect(get(`/api/announcements/${first}`).status).toBe(404)
    expect(get(`/api/announcements/${second}`).body).toMatchObject({ title: 'T', test: true })
    expect(fx.call('GET', '/api/notifications').body.items[0]).toMatchObject({ read: true, payload: { test: true } })
    expect(fx.call('POST', `/api/announcements/${second}/close`).status).toBe(204)
    expect(bars()).toEqual([])
    expect(fx.call('GET', `${A}/an_01D`).body).toMatchObject({ state: 'draft', reads: 0 })
    expect(fx.call('POST', `${A}/an_01D/show-me`, { rev: 9 }).status).toBe(409)
  })

  it('lists those shown now first, then the drafts, then the ended, and counts each', () => {
    const now = Date.now()
    const { fx } = scene(
      announcement({ id: 'an_DRAFT', updated: now }),
      sent({ state: 'withdrawn', withdrawn: now }, 'an_GONE'),
      sent({ barUntil: now - DAY }, 'an_OVER'),
      sent({ published: now - 5 * DAY }, 'an_OLD'),
      sent({}, 'an_NEW'),
      sent({ kind: 'general', bar: false, barUntil: null, published: now - 30 * DAY }, 'an_CENTER'),
    )
    const list = (q = '') => fx.call('GET', `${A}${q}`).body
    const ids = (q: string) => list(q).items.map((a: any) => a.id)
    expect(ids('').slice(0, 4)).toEqual(['an_NEW', 'an_OLD', 'an_CENTER', 'an_DRAFT'])
    expect(ids('?state=ended').sort()).toEqual(['an_GONE', 'an_OVER'])
    expect(list('?state=draft').counts).toEqual({ showing: 3, draft: 1, ended: 2 })
    expect(list('?q=update').counts.draft).toBe(0)
  })
})

describe('sending an announcement', () => {
  const ask = (fx: ReturnType<typeof scene>['fx'], rev = 1) =>
    fx.call('POST', '/api/admin/confirm', { action: 'send_announcement', announcement: 'an_01D', rev })

  it('needs a title and a text in every language that has one of them', () => {
    const texts = {
      'en-US': { title: 'T', body: 'B' },
      'zh-CN': { title: '标题', body: '' },
    }
    const { fx } = scene(announcement({ id: 'an_01D', lang: 'en-US', texts }))
    expect(ask(fx).body.problems).toMatchObject([{ lang: 'zh-CN', code: 'text_missing' }])
    fx.data.announcements[0].texts = { 'en-US': { title: ' ', body: 'B' } }
    expect(ask(fx).body.problems).toMatchObject([{ lang: 'en-US', code: 'text_missing' }])
  })

  it('takes a confirmation once and for ten minutes; one of an earlier draft is stale', () => {
    let now = Date.UTC(2026, 11, 23)
    const fx = createFixtureServer({ mode: 'accounts', signedIn: true, now: () => now })
    fx.data.announcements.push(
      announcement({ id: 'an_01D', lang: 'en-US', texts: { 'en-US': { title: 'T', body: 'B' } } }),
    )
    const send = (confirm: string) => {
      const { status, body } = fx.call('POST', `${A}/an_01D/send`, { confirm })
      return [status, body?.error]
    }
    const late = ask(fx).body.confirm
    now += 600_000
    expect(send(late)).toEqual([404, 'not_found'])
    const old = ask(fx).body.confirm
    fx.data.announcements[0].rev = 2
    expect(send(old)).toEqual([409, 'confirm_stale'])
    expect(send(old)).toEqual([404, 'not_found'])
    expect(send(ask(fx, 2).body.confirm)[0]).toBe(200)
  })
})
