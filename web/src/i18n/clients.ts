// The names of clients and the words about a request's number (docs/api.md, "Client information").

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { clientsEn } from './clients/en-US.ts'
import { clientsZhCN } from './clients/zh-CN.ts'
import type { ClientsMessages } from './clientsTypes.ts'

export type { ClientsMessages }
export const tcl: ClientsMessages = pick({ 'en-US': clientsEn, 'zh-CN': clientsZhCN, 'zh-TW': zhTW.clientsZhTW })
