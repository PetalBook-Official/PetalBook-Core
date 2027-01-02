// The words of the places of addresses, in the language of the page. Imported only by the administration, which loads on
// demand.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { ipPlacesEn } from './ipPlaces/en-US.ts'
import { ipPlacesZhCN } from './ipPlaces/zh-CN.ts'
import type { IpPlacesMessages } from './ipPlacesTypes.ts'

export type { IpPlacesMessages }
export const tip: IpPlacesMessages = pick({ 'en-US': ipPlacesEn, 'zh-CN': ipPlacesZhCN, 'zh-TW': zhTW.ipPlacesZhTW })
