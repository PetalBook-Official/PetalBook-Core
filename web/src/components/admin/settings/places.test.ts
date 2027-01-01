import { describe, expect, it } from 'vitest'
import registries from '@/api/generated/registries.json'
import { SETTING_DEFS } from '@/api/fixtures/data/settingDefs'
import { orgPlace, SITE_OWN, SITE_TABS, sitePlace } from './places'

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

  it('opens a settings tab with at most six lines, and keeps "more" to eight', () => {
    for (const [section, groups] of Object.entries(SITE_TABS)) {
      expect(groups!.first?.length ?? 0, section).toBeLessThanOrEqual(6)
      expect(groups!.more?.length ?? 0, section).toBeLessThanOrEqual(8)
    }
  })
})
