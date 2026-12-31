// The words of the hosts that need no App (GitLab, Gitea and the like): the account's connection and the
// administrators' cards, picked in the language of the page.

import { forgeEn } from './forge/en-US.ts'
import { forgeZhCN } from './forge/zh-CN.ts'
import type { ForgeMessages } from './forgeTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { ForgeMessages }
export const tf: ForgeMessages = pick({
  'en-US': forgeEn as ForgeMessages,
  'zh-CN': forgeZhCN,
  'zh-TW': zhTW.forgeZhTW,
})
