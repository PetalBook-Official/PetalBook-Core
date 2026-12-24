import { describe, expect, it } from 'vitest'
import type { AnnouncementConditions } from '@/api/announcements'
import { announcementsZhCN } from '@/i18n/announcements/zh-CN'
import { announcementsEn } from '@/i18n/announcements/en-US'
import { conditionsSentence, conditionsShort, NONE, versionOk } from './conditions'
import { tan } from '@/i18n/announcements'

const c = (patch: Partial<AnnouncementConditions>): AnnouncementConditions => ({ ...NONE, ...patch })
const below = (platform: 'ios' | 'android', v: string) => ({ platform, from: '', below: v })

describe('conditions in words', () => {
  it('names platforms with the same versions together, and nobody where they cannot be read', () => {
    const w = tan.who
    expect(conditionsShort(NONE)).toBe(w.everyone)
    expect(conditionsShort(null)).toBe(w.unreadable)
    const both = c({ platforms: [below('ios', '1.4.0'), below('android', '1.4.0')], role: 'org_admin' })
    expect(conditionsShort(both)).toBe(
      `${w.platforms.ios}${w.joinPlatforms}${w.platforms.android} ${w.below('1.4.0')}${w.joinParts}${w.orgAdmin}`,
    )
    expect(conditionsSentence(both)).toContain(w.updates)
    expect(conditionsSentence(c({ role: 'org_admin' }))).not.toContain(w.updates)
  })

  it('reads as a sentence in both languages', () => {
    const zh = announcementsZhCN.who
    expect(zh.sentence(zh.onDevices('低于 1.4.0', 'Android或iOS'), '', true)).toBe(
      '在低于 1.4.0 的 Android 或 iOS 上，组织管理员会看到。',
    )
    expect(zh.sentence('', '简体中文', false)).toBe('使用简体中文的人会看到。')
    const en = announcementsEn.who
    expect(en.sentence(en.onDevices('below 1.4.0', 'Android or iOS'), '', true)).toBe(
      'Organization administrators see it on Android or iOS (below 1.4.0).',
    )
  })

  it('knows a version number', () => {
    for (const v of ['1', '1.4.0', '1.4.0-beta.2', '1.2.3.4']) expect(versionOk(v)).toBe(true)
    for (const v of ['', 'v1.4', '1.4.', '1.2.3.4.5', '1.4 beta', '1.'.repeat(20)]) expect(versionOk(v)).toBe(false)
  })
})
