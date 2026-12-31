// The words of custom roles, in the language of the page: the console's Roles page and role editor, the roles of a
// person and of a group, and the role picker of a space's members.

import { rolesEn } from './roles/en-US.ts'
import { rolesZhCN } from './roles/zh-CN.ts'
import type { RolesMessages } from './rolesTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { RolesMessages }
export const tr: RolesMessages = pick({ 'en-US': rolesEn, 'zh-CN': rolesZhCN, 'zh-TW': zhTW.rolesZhTW })
