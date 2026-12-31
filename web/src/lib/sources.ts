import { pick } from '@/i18n'
import { sourcesZhCN } from '@/i18n/sources/zh-CN.ts'
import { zhTW } from '@/i18n/zhTW.ts'

// The sources a space offers when it has chosen none (space.yml `sources:`), in the language of the page.
const sourcesEn = ['Original', 'Internet', 'Book', 'Film', 'Music', 'Conversation']
export const DEFAULT_SOURCES: string[] = [
  ...pick<readonly string[]>({ 'en-US': sourcesEn, 'zh-CN': sourcesZhCN, 'zh-TW': zhTW.sourcesZhTW }),
]
