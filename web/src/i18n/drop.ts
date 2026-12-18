// The words of the drop area, in the language of the page.

import { lang } from './index.ts'
import { dropEn } from './drop/en-US.ts'
import { dropZhCN } from './drop/zh-CN.ts'
import type { DropMessages } from './dropTypes.ts'

export type { DropMessages }
export const tdr: DropMessages = lang === 'en' ? dropEn : dropZhCN
