// The words of the safeguards on administrators' views of people and exports (docs/api.md, "Administrators' views of
// people"): the approvals list, the view-as dialog's waiting states, the person's consent, in the language of the page.

import { pick } from './current.ts'
import { zhTW } from './zhTW.ts'
import { safeguardsEn } from './safeguards/en-US.ts'
import { safeguardsZhCN } from './safeguards/zh-CN.ts'
import type { SafeguardsMessages } from './safeguardsTypes.ts'

export type { SafeguardsMessages }
export const tsg: SafeguardsMessages = pick({
  'en-US': safeguardsEn,
  'zh-CN': safeguardsZhCN,
  'zh-TW': zhTW.safeguardsZhTW,
})
