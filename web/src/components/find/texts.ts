// The words of the anchors in the language of the page, loaded with the index at the first use.

import { content } from '@/i18n'
import type { FindTexts } from './texts.source'

export let texts: FindTexts

export async function loadTexts() {
  const read = content === 'zh-CN' ? import('virtual:find-texts/zh-CN') : import('virtual:find-texts/en-US')
  texts = (await read).default
}
