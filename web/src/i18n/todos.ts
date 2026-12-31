// The words of the to-dos with reminders, in the language of the page.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { todosEn } from './todos/en-US.ts'
import { todosZhCN } from './todos/zh-CN.ts'
import type { TodosMessages } from './todosTypes.ts'

export type { TodosMessages }
export const ttd: TodosMessages = pick({ 'en-US': todosEn, 'zh-CN': todosZhCN, 'zh-TW': zhTW.todosZhTW })
