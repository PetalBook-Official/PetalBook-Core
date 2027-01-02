import { describe, expect, it } from 'vitest'
import registries from '@/api/generated/registries.json'
import { SETTING_DEFS } from '@/api/fixtures/data/settingDefs'
import { arrange, orgPlace, SITE_OWN, SITE_TABS, sitePlace, type Group } from './places'

const KEYS: string[] = registries.settingKeys
// The registry's keys that GET /api/admin/settings does not list: their editors take their own route.
const OWN_ROUTE = ['audit.places', 'moderation.words']
// `moderation.words` has a layer for an organization; no list of settings says so.
const LAYERED = new Set([
  ...SETTING_DEFS.filter((s) => s.layers.includes('tenant')).map((s) => s.key),
  'moderation.words',
])

describe('where the settings are', () => {
  it('gives every key of the registry a place', () => {
    const lost = KEYS.filter((k) => !sitePlace(k))
    expect(lost, `give these a place in settings/places.ts: ${lost.join(', ')}`).toEqual([])
  })

  it('names only keys of the registry, each once', () => {
    const named = [...Object.values(SITE_TABS).flatMap((g) => Object.values(g!).flat()), ...Object.keys(SITE_OWN)]
    expect(named.filter((k) => !KEYS.includes(k!))).toEqual([])
    expect(named.filter((k, i) => named.indexOf(k) !== i)).toEqual([])
  })

  it('has a fixture for every key a list of settings can hold', () => {
    const have = new Set(SETTING_DEFS.map((s) => s.key))
    expect(KEYS.filter((k) => !have.has(k) && !OWN_ROUTE.includes(k))).toEqual([])
  })

  it('places every key with a layer for organizations in their console too', () => {
    expect([...LAYERED].filter((k) => !orgPlace(k))).toEqual([])
  })

  it('has at most three groups on a page, in the console of an organization too', () => {
    for (const where of [sitePlace, (k: string) => orgPlace(k), (k: string) => orgPlace(k, { emergency: true })]) {
      const groups = new Map<string, Set<string>>()
      for (const key of KEYS) {
        const place = where(key)
        if (!place?.group || place.group === 'first') continue
        const page = `${place.section}/${place.tab}`
        groups.set(page, (groups.get(page) ?? new Set()).add(place.group))
      }
      for (const [page, own] of groups) expect(own.size, page).toBeLessThanOrEqual(3)
    }
  })
})

describe('the folding of a settings tab', () => {
  const lines = (n: number, group: Group, from = 0) => Array.from({ length: n }, (_, i) => ({ i: from + i, group }))
  const of = (items: { i: number; group: Group }[]) => arrange(items, (it) => it.group)

  it('folds nothing on a page of ten lines or fewer', () => {
    const items = [...lines(2, 'first'), ...lines(8, 'apps', 2)]
    expect(of(items)).toEqual({ shown: items, folds: [] })
  })

  it('folds a group of a longer page, and none of fewer than four lines', () => {
    const { shown, folds } = of([...lines(4, 'first'), ...lines(4, 'apps', 4), ...lines(3, 'thirdParty', 8)])
    expect(folds.map((f) => [f.id, f.items.length])).toEqual([['apps', 4]])
    expect(shown.map((it) => it.i)).toEqual([0, 1, 2, 3, 8, 9, 10])
  })

  it('counts what is left after hiding', () => {
    const items = [...lines(6, 'first'), ...lines(5, 'apps', 6)]
    expect(of(items).folds).toHaveLength(1)
    expect(of(items.slice(1)).folds).toEqual([])
  })

  it('counts the settings of a form in its group', () => {
    const { folds } = arrange(lines(6, 'first'), (it) => it.group, { repos: 9 })
    expect(folds).toEqual([{ id: 'repos', items: [] }])
  })
})

// The tabs that draw the lines of the site's settings: every placed line has to be on one of them.
const LINE_TABS =
  'users tenants spaces storage exports statistics security mail links audit reports feedback status daily'

describe('a setting placed on a line', () => {
  it('is on a section whose settings tab draws lines', () => {
    const lost = KEYS.filter((k) => {
      const place = sitePlace(k)
      return place?.group && !LINE_TABS.split(' ').includes(place.section)
    })
    expect(lost).toEqual([])
  })
})
