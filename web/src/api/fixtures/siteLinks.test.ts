import { describe, expect, it } from 'vitest'
import type { AdminSiteLink, SiteLink, SiteLinks } from '../types'
import { createFixtureServer } from './server'
import { addSiteLink, OWN_LINKS_MAX } from './siteLinks'

// The fixtures' links answer as docs/api.md, "Links", says.

const own = (part: Partial<AdminSiteLink> = {}): AdminSiteLink => ({
  id: '',
  kind: 'own',
  names: { 'zh-CN': '状态', 'en-US': '' },
  icon: '',
  url: 'https://status.example.test/path?key=1',
  on: true,
  places: { menu: 'label' },
  ...part,
})
const start = () => {
  const fx = createFixtureServer({ mode: 'accounts', signedIn: true })
  const read = () => fx.call('GET', '/api/admin/links').body as SiteLinks
  const put = (links: AdminSiteLink[], rev = read().rev) => fx.call('PUT', '/api/admin/links', { rev, links })
  return { fx, read, put }
}

describe('the links of the site', () => {
  it('begin with the built-in two; the menu has the rules alone until there is an address for help', () => {
    const { fx, read, put } = start()
    expect(read()).toMatchObject({ rev: 1, max: 20, links: [{ kind: 'help' }, { kind: 'rules' }] })
    const kinds = () => fx.call('GET', '/api/settings').body.links.map((l: { kind: string }) => l.kind)
    expect(kinds()).toEqual(['rules'])
    expect(put(read().links.map((l) => (l.kind === 'help' ? { ...l, url: 'mailto:it@example.test' } : l))).status).toBe(
      200,
    )
    expect(kinds()).toEqual(['help', 'rules'])
  })

  it('show one of their own only where it is to be, and never one that is off', () => {
    const { fx, read, put } = start()
    put([
      own({ names: { 'zh-CN': 'a', 'en-US': '' } }),
      ...read().links,
      own({ places: { signIn: 'icon' } }),
      own({ places: { shared: 'label' } }),
      own({ places: { sidebar: 'icon' } }),
      own({ places: { about: 'label' } }),
      own({ on: false }),
    ])
    const of = (path: string) => fx.call('GET', path).body.links as (SiteLink & { on?: unknown })[]
    expect(of('/api/settings').map((l) => l.kind)).toEqual(['own', 'rules', 'own', 'own'])
    expect(of('/api/auth/providers').map((l) => l.kind)).toEqual(['rules', 'own', 'own'])
    // Where else a link is, and whether it is on, is told to nobody who does not see it there.
    expect(of('/api/auth/providers').map((l) => l.places)).toEqual([{}, { signIn: 'icon' }, { shared: 'label' }])
    expect(of('/api/settings')[1].places).toEqual({ menu: 'label', about: 'label' })
    expect(Object.keys(of('/api/auth/providers')[0]).sort()).toEqual(['icon', 'id', 'kind', 'names', 'places', 'url'])
  })

  it('keep the built-in two, whatever is sent', () => {
    const { read, put } = start()
    const [help, rules] = read().links
    expect(put([help]).status).toBe(400)
    expect(put([rules, rules]).status).toBe(400)
    const r = put([{ ...rules, on: false, places: {} }, help])
    expect(r.status).toBe(200)
    expect(r.body.links[0]).toMatchObject({ kind: 'rules', on: true, places: {} })
  })

  it('take each place with its look, in one order, and an icon alone only at the foot of a page', () => {
    const { read, put } = start()
    const places = { shared: 'icon', signIn: 'label', about: 'label', sidebar: 'icon', menu: 'label' } as const
    const r = put([...read().links, own({ places })])
    expect(Object.keys(r.body.links[2].places)).toEqual(['menu', 'sidebar', 'about', 'signIn', 'shared'])
    expect(r.body.links[2].places).toEqual(places)
  })

  it.each([
    ['names', own({ names: { 'zh-CN': ' ', 'en-US': '' } })],
    ['names.zh-CN', own({ names: { 'zh-CN': 'x'.repeat(61), 'en-US': '' } })],
    ['url', own({ url: '' })],
    ['url', own({ url: 'http://example.test/' })],
    ['url', own({ url: 'https://me:secret@example.test/' })],
    ['places', own({ places: {} })],
    ['places', own({ places: { menu: 'icon' } })],
    ['places', own({ places: { sidebar: 'label' } })],
    ['places', own({ places: { help: 'label' } as AdminSiteLink['places'] })],
    ['places', own({ places: { signIn: 'big' as 'icon' } })],
    ['places', own({ places: { footer: 'label' } as AdminSiteLink['places'] })],
  ])('refuse a wrong %s and say where it is', (field, link) => {
    const { read, put } = start()
    const r = put([...read().links, link])
    expect(r.status).toBe(400)
    expect(JSON.stringify(r.body)).toContain(`links[2].${field}`)
  })

  it('take twenty of their own and no more', () => {
    const { fx, read, put } = start()
    for (let i = 0; i < OWN_LINKS_MAX; i++) addSiteLink(fx.data.admin.links, { id: `L${i}` })
    expect(put([...read().links, own()]).status).toBe(400)
    expect(put(read().links.toReversed()).status).toBe(200)
  })

  it('refuse a list that was read before somebody else wrote it', () => {
    const { read, put } = start()
    const old = read()
    expect(put([...old.links, own()]).body.rev).toBe(old.rev + 1)
    const late = put(old.links, old.rev)
    expect(late.status).toBe(409)
    expect(late.body.error).toBe('conflict')
  })

  it('write one row to the audit log, with the host and never the whole address, and none for no change', () => {
    const { fx, read, put } = start()
    put([...read().links, own()])
    const row = fx.data.admin.audit[0]
    expect(row).toMatchObject({
      kind: 'links_changed',
      detail: { added: [{ name: '状态', host: 'status.example.test' }] },
    })
    expect(JSON.stringify(row)).not.toContain('key=1')
    const count = fx.data.admin.audit.length
    put(read().links)
    expect(fx.data.admin.audit).toHaveLength(count)
  })
})
