// The words of the dialogs that add people: the picker, the CSV import, the invitation links.

import { peopleEn } from './people/en-US.ts'
import { peopleZhCN } from './people/zh-CN.ts'
import type { PeopleMessages } from './peopleTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { PeopleMessages }
export const tp: PeopleMessages = pick({ 'en-US': peopleEn, 'zh-CN': peopleZhCN, 'zh-TW': zhTW.peopleZhTW })
