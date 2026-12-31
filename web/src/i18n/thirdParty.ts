// The words of third-party apps and tokens, in the language of the page: the administration's "Third-party apps and tokens", a space's
// row, a person's "Third-party apps and tokens" and the consent page. Imported only by those, which load on demand.

import { thirdPartyEn } from './thirdParty/en-US.ts'
import { thirdPartyZhCN } from './thirdParty/zh-CN.ts'
import type { ThirdPartyMessages } from './thirdPartyTypes.ts'
import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'

export type { ThirdPartyMessages }
export const ttp: ThirdPartyMessages = pick({
  'en-US': thirdPartyEn,
  'zh-CN': thirdPartyZhCN,
  'zh-TW': zhTW.thirdPartyZhTW,
})
