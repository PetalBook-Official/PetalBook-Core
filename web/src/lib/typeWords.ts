// The types a space takes, in words (docs/api.md, "Which types may be attached"): what a page can show as one group,
// then single extensions.

import { t } from '@/i18n'
import { AT_SHOWN, SHOWN_TYPES } from './fileTypes'

export function typeWords(rule: readonly string[]): string {
  const { shown, sep } = t.files.types
  const whole = rule.includes(AT_SHOWN) || SHOWN_TYPES.every((e) => rule.includes(e))
  const others = rule.filter((e) => e !== AT_SHOWN && !(whole && SHOWN_TYPES.includes(e)))
  return [...(whole ? [shown] : []), ...others.map((e) => `.${e}`)].join(sep)
}
