import type { Language } from '@/i18n/languages'

// Where a week starts, for the calendar and the timeline: the browser's own week info for the person's tag when it has
// it (Intl.Locale's getWeekInfo, `weekInfo` in older Chromium; Firefox has neither), else this table, which is CLDR's
// for the registry tags. True for Monday, false for Sunday.
const MONDAY: Record<Language, boolean> = {
  'en-US': false,
  'en-GB': true,
  'zh-CN': true,
  'zh-TW': false,
  'zh-HK': false,
  'zh-SG': false,
}

interface WithWeekInfo {
  getWeekInfo?: () => { firstDay: number }
  weekInfo?: { firstDay: number }
}

export function weekStartsOnMonday(
  tag: Language,
  locale: (tag: string) => WithWeekInfo = (t) => new Intl.Locale(t) as WithWeekInfo,
): boolean {
  try {
    const l = locale(tag)
    const week = l.getWeekInfo?.() ?? l.weekInfo
    if (week) return week.firstDay === 1
  } catch {
    // No week info for this tag: the table has it.
  }
  return MONDAY[tag]
}
