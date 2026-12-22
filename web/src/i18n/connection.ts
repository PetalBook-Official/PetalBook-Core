// The words about the connection to the server, in the language of the page.

import { connectionEn } from './connection/en-US.ts'
import { connectionZhCN } from './connection/zh-CN.ts'
import type { ConnectionMessages } from './connectionTypes.ts'
import { pick } from './current.ts'

export type { ConnectionMessages }
export const tcn: ConnectionMessages = pick({ 'en-US': connectionEn, 'zh-CN': connectionZhCN })
