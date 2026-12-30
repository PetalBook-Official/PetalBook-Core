// The words of mail, registration, email verification and password reset, in the language of the page.

import { mailEn } from './mail/en-US.ts'
import { mailZhCN } from './mail/zh-CN.ts'
import type { MailMessages } from './mailTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { MailMessages }
export const tm: MailMessages = pick({ 'en-US': mailEn, 'zh-CN': mailZhCN, 'zh-TW': zhTW.mailZhTW })
