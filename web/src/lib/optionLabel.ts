import { defaultLanguage, lang } from '@/i18n'
import { fallback } from '@/i18n/languages'
import type { DailyOption } from '@/api/types'

// The name of one value of a daily option in the person's language: its label under the person's tag, else under
// their content tag, else the default language in effect's, else the value itself (the labels are keyed by registry tag).
export function optionLabel(v: DailyOption['values'][number]): string {
  for (const tag of fallback(lang, defaultLanguage)) if (v.label[tag]) return v.label[tag]
  return v.value
}
