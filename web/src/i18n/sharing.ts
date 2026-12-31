// The texts of sharing: a space open to its organization (docs/api.md, "Sharing: a space open to its organization").
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { sharingEn } from './sharing/en-US.ts'
import { sharingZhCN } from './sharing/zh-CN.ts'
import type { SharingMessages } from './sharingTypes.ts'

export type { SharingMessages }
export const tsh: SharingMessages = pick({ 'en-US': sharingEn, 'zh-CN': sharingZhCN, 'zh-TW': zhTW.sharingZhTW })
