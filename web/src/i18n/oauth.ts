// The words of OAuth for MCP clients, in the language of the page: the consent page, "connected apps" in the account settings
// and the administration's switch and list. Imported only by those, which load on demand: the main bundle does not carry them.

import { oauthEn } from './oauth/en-US.ts'
import { oauthZhCN } from './oauth/zh-CN.ts'
import type { OAuthMessages } from './oauthTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { OAuthMessages }
export const oa: OAuthMessages = pick({ 'en-US': oauthEn, 'zh-CN': oauthZhCN, 'zh-TW': zhTW.oauthZhTW })
