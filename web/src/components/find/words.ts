// What else a section or a tab is called, in Chinese and in English: both lists are at hand whichever language is on.

import { findEn } from '@/i18n/find/en-US.ts'
import { findZhCN } from '@/i18n/find/zh-CN.ts'

export const synonyms = (key: string): string[] =>
  [findEn, findZhCN].map((f) => (f.words as Record<string, string>)[key] ?? '').filter(Boolean)
