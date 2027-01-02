// The words of the anchors in the language of the page, loaded with the index at the first use.

import { pick } from '@/i18n'
import type { FindTexts } from './texts.source'

export let texts: FindTexts

export async function loadTexts() {
  const read = pick({
    'en-US': () => import('virtual:find-texts/en-US'),
    'zh-CN': () => import('virtual:find-texts/zh-CN'),
    'zh-TW': () => import('virtual:find-texts/zh-TW'),
  })
  texts = (await read()).default
}
