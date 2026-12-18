// The words of the notification center, in the language of the page.

import { notifyEn } from './notify/en-US.ts'
import { notifyZhCN } from './notify/zh-CN.ts'
import type { NotifyMessages } from './notifyTypes.ts'
import { pick } from './current.ts'

export type { NotifyMessages }
export const tn: NotifyMessages = pick({ 'en-US': notifyEn, 'zh-CN': notifyZhCN })
