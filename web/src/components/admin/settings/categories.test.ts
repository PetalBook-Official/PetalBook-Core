import { describe, expect, it } from 'vitest'
import registries from '@/api/generated/registries.json'
import { tenantsEn } from '@/i18n/tenants/en-US'
import { tenantsZhCN } from '@/i18n/tenants/zh-CN'
import { categoryOf, GROUP_IDS, groupOfCategory, SETTING_GROUPS } from './categories'

// The settings page is split into groups, a tab each. A category that no group names would be reached only by the
// fallback, so the registry's categories must all be assigned by name, each to one group.
const categories = [...new Set(registries.settingKeys.map(categoryOf))].filter((c) => c !== 'welcome')

describe('the groups of the settings page', () => {
  it('assigns every category of the registry to a group, by name', () => {
    const named = SETTING_GROUPS.flatMap((g) => g.categories as readonly string[])
    expect(categories.filter((c) => !named.includes(c))).toEqual([])
  })

  it('names only categories the registry has', () => {
    const named = SETTING_GROUPS.flatMap((g) => g.categories as readonly string[])
    expect(named.filter((c) => !categories.includes(c))).toEqual([])
  })

  it('assigns no category to two groups', () => {
    const named = SETTING_GROUPS.flatMap((g) => g.categories as readonly string[])
    expect(named.filter((c, i) => named.indexOf(c) !== i)).toEqual([])
  })

  it('has between five and seven groups, each with words in both languages and none called "settings"', () => {
    expect(GROUP_IDS.length).toBeGreaterThanOrEqual(5)
    expect(GROUP_IDS.length).toBeLessThanOrEqual(7)
    for (const words of [tenantsEn.settings.groupTabs, tenantsZhCN.settings.groupTabs] as Record<string, string>[]) {
      for (const id of GROUP_IDS) expect(words[id]?.trim()).toBeTruthy()
      expect(new Set(GROUP_IDS.map((id) => words[id])).size).toBe(GROUP_IDS.length)
    }
    expect(GROUP_IDS).not.toContain('settings')
  })

  it('puts a category no group knows in the last group, so that no setting is out of reach', () => {
    expect(groupOfCategory('nothing')).toBe(GROUP_IDS[GROUP_IDS.length - 1])
    expect(groupOfCategory('quota')).toBe('limits')
  })
})
