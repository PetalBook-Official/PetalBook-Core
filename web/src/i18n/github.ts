// The words of GitHub: making a repository for a new space, the account's
// connection, a space's GitHub credential and the administrators' App. One module
// for all four, picked in the language of the page.

import { githubEn } from './github/en-US.ts'
import { githubZhCN } from './github/zh-CN.ts'
import type { GitHubMessages } from './githubTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { GitHubMessages }
export const tg: GitHubMessages = pick({
  'en-US': githubEn as GitHubMessages,
  'zh-CN': githubZhCN,
  'zh-TW': zhTW.githubZhTW,
})
