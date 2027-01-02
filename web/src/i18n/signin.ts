// The words of the sign-in pages, the passkeys and the captcha, in the language of the page. The pages
// that use them load on demand, so the main bundle does not carry them.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { signinEn } from './signin/en-US.ts'
import { signinZhCN } from './signin/zh-CN.ts'
import type { SigninMessages } from './signinTypes.ts'

export type { SigninMessages }
export const ts: SigninMessages = pick({ 'en-US': signinEn, 'zh-CN': signinZhCN, 'zh-TW': zhTW.signinZhTW })
