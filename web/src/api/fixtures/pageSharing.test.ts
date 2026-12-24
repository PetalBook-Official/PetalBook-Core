import { beforeEach, describe, expect, it } from 'vitest'
import type { SharedPage } from '../types'
import { foreignSpace } from './data/scenes'
import type { SpaceData } from './data/model'
import { createFixtureServer, type FixtureServer } from './server'

// The fixtures' routes of a shared page answer as docs/api.md, "Sharing one page, and links", says.

const PLAN = '01FPLAN001'
const OTHER = '01FPLAN002'
const page = (id: string, title: string, body: string) => ({
  id,
  folder: 'Secret folder',
  file: `${title}.md`,
  meta: { title, status: 'draft', cover: '/assets/sea.jpg' },
  body,
  updated: Date.parse('2026-12-01T00:00:00Z'),
})
let fx: FixtureServer
// The person's own space, whose page they share, and one of somebody else.
let own: SpaceData
let theirs: SpaceData
beforeEach(() => {
  fx = createFixtureServer({ mode: 'accounts', signedIn: true })
  own = fx.data.spaces[0]
  own.pages.push(
    page(PLAN, 'Plan', `See [the other](/p/${OTHER} "x"), [a site](https://example.com) and ![](assets/a.png)`),
  )
  own.pages.push(page(OTHER, 'Other', 'words'))
  theirs = foreignSpace(fx)
  theirs.pages.push(page(PLAN, 'Their plan', 'words'))
})
const at = (id = PLAN) => `/api/spaces/${own.info.id}/pages/${id}/sharing`
const put = (who: string, more = {}, id = PLAN) =>
  fx.call('PUT', at(id), { who, access: who === 'members' ? '' : 'read', ...more })
const linkOf = (url: string) => {
  const [link, key] = url.split('/l/')[1].split('#')
  return { link, key }
}
const open = ({ link, key }: { link: string; key: string }) => fx.call('POST', `/api/links/${link}/open`, { key })
const site = (key: string) => fx.data.admin.settings.find((s) => s.key === key)!.site

describe('the sharing of a page', () => {
  it('makes a link with a link step, keeps it between the two, and drops it when they are left', () => {
    expect(fx.call('GET', at()).body).toMatchObject({ general: { who: 'members', access: '' }, link: null })
    expect(put('organization').body.error).toBe('no_organization')
    const first = linkOf(put('signedIn').body.link.url)
    expect(linkOf(put('anyone').body.link.url)).toEqual(first)
    expect(put('members').body.link).toBeNull()
    expect(linkOf(put('anyone').body.link.url)).not.toEqual(first)
    const before = linkOf(fx.call('GET', at()).body.link.url)
    fx.call('POST', `${at()}/link/renew`)
    fx.data.auth.signedIn = null
    expect(open(before).status).toBe(404)
  })

  it('is limited by the setting, and stopped by it at once', () => {
    const link = linkOf(put('anyone').body.link.url)
    site('sharing.maxOpen').value = 'signedIn'
    const now = fx.call('GET', at()).body
    expect([now.general.who, now.inEffect.who, now.reason.key]).toEqual(['anyone', 'signedIn', 'sharing.maxOpen'])
    put('members')
    expect(put('anyone').body).toMatchObject({ error: 'setting_restricted', current: { general: { who: 'members' } } })
    fx.data.auth.signedIn = null
    expect(open(link).status).toBe(404)
  })
})

describe('a page by its link', () => {
  it('is read without an account at anyone, and names nothing of the space', () => {
    const link = linkOf(put('anyone').body.link.url)
    fx.data.auth.signedIn = null
    const P = `/api/shared/${own.info.id}/${PLAN}`
    expect(fx.call('GET', P).status).toBe(404)
    expect(open({ ...link, key: 'wrong' }).body.error).toBe('not_found')
    expect(open(link).body).toEqual({ kind: 'page', space: own.info.id, page: PLAN, access: 'read', guest: true })
    const p = fx.call('GET', P).body as SharedPage
    expect(p).toMatchObject({ space: null, title: 'Plan', guest: true, openLinks: [], cover: '/assets/sea.jpg' })
    expect(p.body).toMatch(
      /^See \[the other\]\(hidden:\w+\), \[a site\]\(https:\/\/example\.com\) and !\[\]\(\/assets\/a\.png\)$/,
    )
    for (const word of ['Secret folder', 'draft', OTHER, own.info.name]) expect(JSON.stringify(p)).not.toContain(word)
    expect(fx.call('GET', `${P}/files/assets/a.png`).status).toBe(200)
    expect(fx.call('GET', `${P}/files/assets/b.png`).status).toBe(404)
  })

  it('asks for an account at signedIn, and sends a member to the page in the space', () => {
    const link = linkOf(put('signedIn').body.link.url)
    expect(open(link).status).toBe(200)
    expect(fx.call('GET', `/api/shared/${own.info.id}/${PLAN}`).body).toEqual({
      redirect: `/s/${own.info.id}/p/${PLAN}`,
    })
    fx.data.auth.signedIn = null
    expect([open(link).status, open(link).body.error]).toEqual([401, 'sign_in_required'])
  })

  it('is in the list of a person who opened it, until they leave it or are blocked', () => {
    theirs.pageSharing = { [PLAN]: { who: 'signedIn', link: { id: '01FLINK001', key: 'k', ends: null }, openers: [] } }
    const P = `/api/shared/${theirs.info.id}/${PLAN}`
    const titles = () => (fx.call('GET', '/api/shared').body.items as { title: string }[]).map((x) => x.title)
    expect(titles()).toEqual([])
    expect(open({ link: '01FLINK001', key: 'k' }).body.guest).toBe(false)
    expect(titles()).toEqual(['Their plan'])
    expect(fx.call('DELETE', `${P}/me`).status).toBe(204)
    expect([titles(), fx.call('GET', P).status]).toEqual([[], 404])
    open({ link: '01FLINK001', key: 'k' })
    theirs.pageSharing[PLAN].openers[0].blocked = true
    expect(open({ link: '01FLINK001', key: 'k' }).status).toBe(404)
    expect(fx.call('DELETE', `${P}/me`).status).toBe(404)
  })
})

describe('a page edited with an account', () => {
  const me = () => fx.data.auth.signedIn!
  const P = () => `/api/shared/${theirs.info.id}/${PLAN}`
  const named = (access: 'read' | 'edit') => [{ user: me(), access, at: 0, by: me() }]
  beforeEach(() => {
    theirs.pageSharing = { [PLAN]: { who: 'members', link: null, openers: [], people: named('edit') } }
  })

  it('is saved with what the hidden links stand for, and refused with one that is not of the page', () => {
    const p = theirs.pages.find((x) => x.id === PLAN)!
    p.body = `See [the other](/p/${OTHER} "x")`
    const seen = fx.call('GET', P()).body as SharedPage
    expect(seen).toMatchObject({ access: 'edit', editTitle: true })
    const saved = fx.call('PUT', P(), { baseRev: seen.rev, title: 'Named', body: `New. ${seen.body}` })
    expect([saved.status, p.body, p.meta.title]).toEqual([200, `New. See [the other](/p/${OTHER} "x")`, 'Named'])
    const wrong = fx.call('PUT', P(), { baseRev: saved.body.rev, body: '[x](hidden:nothing)' })
    expect([wrong.status, wrong.body.error]).toEqual([409, 'share_reference'])
  })

  it('takes a link back that was cut and saved, for the person it was given to', () => {
    const p = theirs.pages.find((x) => x.id === PLAN)!
    p.body = `See [the other](/p/${OTHER} "x")`
    const seen = fx.call('GET', P()).body as SharedPage
    const cut = fx.call('PUT', P(), { baseRev: seen.rev, body: 'cut' })
    const back = fx.call('PUT', P(), { baseRev: cut.body.rev, body: `Back. ${seen.body}` })
    expect([back.status, p.body]).toEqual([200, `Back. See [the other](/p/${OTHER} "x")`])
  })

  it('an accepted invitation gives its access to a person who is on the page already', () => {
    const email = fx.data.auth.users.find((x) => x.id === me())!.email
    const rec = theirs.pageSharing![PLAN]
    rec.people = named('read')
    rec.invited = [{ id: 'I', email, access: 'edit', at: 0, sent: 1, expires: Date.now() + 100_000, by: 'someone' }]
    expect((fx.call('GET', P()).body as SharedPage).access).toBe('read')
    expect(fx.call('POST', `${P()}/accept`).status).toBe(204)
    expect((fx.call('GET', P()).body as SharedPage).access).toBe('edit')
    expect([rec.people.length, rec.invited]).toEqual([1, []])
  })

  it('is stopped by the setting and by a change of the access at the next request', () => {
    const rev = (fx.call('GET', P()).body as SharedPage).rev
    site('sharing.maxEdit').value = 'organization'
    expect(fx.call('PUT', P(), { baseRev: rev, body: 'x' }).status).toBe(403)
    site('sharing.maxEdit').value = 'signedIn'
    theirs.pageSharing![PLAN].people = named('read')
    expect(fx.call('PUT', P(), { baseRev: rev, body: 'x' }).status).toBe(403)
    theirs.pageSharing![PLAN].people = []
    expect(fx.call('PUT', P(), { baseRev: rev, body: 'x' }).status).toBe(404)
  })

  it('people are added by address without a word on whether it has an account', () => {
    const add = (people: object[]) => fx.call('POST', `${at()}/people`, { people, access: 'read' })
    const one = add([{ email: 'nobody@example.org' }])
    expect(one.status).toBeLessThan(300)
    expect(fx.call('GET', at()).body.invited).toMatchObject([{ email: 'nobody@example.org', state: 'waiting' }])
    expect(add([{ id: 'nobody' }]).body).toMatchObject({ error: 'user_not_found', index: 0 })
  })
})
