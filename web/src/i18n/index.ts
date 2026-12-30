// The interface language and its texts. `lang` is the person's own tag, `content` the tag whose texts the page reads,
// `t` those texts, and `pick` chooses among anything else that differs by language. See current.ts for how the
// language is decided.

import { en } from './en-US.ts'
import { pick, type Content } from './current.ts'
import type { Messages } from './types.ts'
import { zhCN } from './zh-CN.ts'
import { zhTW } from './zhTW.ts'

export {
  DEFAULT_LANG_KEY,
  LANG_KEY,
  adoptAccountLanguage,
  content,
  decideLanguage,
  defaultLanguage,
  lang,
  languages,
  pick,
  rememberDefaultLanguage,
  setLanguage,
  tagFor,
} from './current.ts'
export type { ByContent, Content, Lang } from './current.ts'
export { isLanguage as isLang } from './languages.ts'
export type { Messages }

// Every language's texts, for the few places that write in a language that is not the page's. Those of zh-TW are there
// only on a page of theirs; on any other the Simplified ones stand in.
export const dictionaries: Record<Content, Messages> = { 'en-US': en, 'zh-CN': zhCN, 'zh-TW': zhTW.zhTW ?? zhCN }

export const t: Messages = pick(dictionaries)
