// The words of the organizations section of the settings, the dialog of leaving or removing, and accepting an invitation.

import { orgsEn } from './orgs/en-US.ts'
import { orgsZhCN } from './orgs/zh-CN.ts'
import type { OrgsMessages } from './orgsTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { OrgsMessages }
export const torg: OrgsMessages = pick({ 'en-US': orgsEn, 'zh-CN': orgsZhCN, 'zh-TW': zhTW.orgsZhTW })
