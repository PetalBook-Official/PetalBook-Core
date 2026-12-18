// The words of public pages in both languages, so that the page menu's search finds an action whichever one the
// interface is in (as the rest of that menu does with `en` and `zhCN`).

import { publishEn } from './publish/en-US.ts'
import { publishZhCN } from './publish/zh-CN.ts'

export const enPublish = publishEn
export const zhPublish = publishZhCN
