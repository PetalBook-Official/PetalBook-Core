import { describe, expect, it } from 'vitest'
import registries from '@/api/generated/registries.json'
import { tenantsEn } from '@/i18n/tenants/en-US'
import { tenantsZhCN } from '@/i18n/tenants/zh-CN'
import { categoryOf } from './settings/categories'

// Every setting and every category of the registry has a name in both languages, so that no page ever shows a raw key
// (`features.feedback`, `storage.target.createsPerHour`, the category `limits`). A setting added to the registry without
// its words fails here.
const keys = registries.settingKeys
const categories = [...new Set(keys.map(categoryOf))]

describe('the labels of the settings', () => {
  for (const [name, words] of [
    ['en', tenantsEn.settings],
    ['zh-CN', tenantsZhCN.settings],
  ] as const) {
    it(`${name} names every registered setting`, () => {
      const names = words.names as Record<string, string>
      expect(keys.filter((k) => !names[k]?.trim())).toEqual([])
      expect(keys.filter((k) => names[k] === k)).toEqual([])
    })

    it(`${name} names every category`, () => {
      const groups = words.groups as Record<string, string>
      expect(categories.filter((c) => !groups[c]?.trim())).toEqual([])
      expect(categories.filter((c) => groups[c] === c)).toEqual([])
    })

    it(`${name} names every level of the storage rule`, () => {
      const choices = words.choices as Record<string, Record<string, string>>
      const levels = ['off', 'suggest', 'new', 'all']
      expect(levels.filter((v) => !choices['storage.remotes.scope']?.[v]?.trim())).toEqual([])
    })
  }
})
