// What else a section or a tab is called, in Chinese and in English: both lists are at hand whichever language is on, and
// that of Traditional Chinese on its own pages.

import { findEn } from '@/i18n/find/en-US.ts'
import { findZhCN } from '@/i18n/find/zh-CN.ts'
import { zhTWIfRead } from '@/i18n/zhTW.ts'

export const synonyms = (key: string): string[] =>
  [findEn, findZhCN, zhTWIfRead.findZhTW]
    .map((f) => (f?.words as Record<string, string> | undefined)?.[key] ?? '')
    .filter(Boolean)
