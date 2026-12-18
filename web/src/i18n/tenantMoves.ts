// The words of moving spaces between organisations and merging organisations (docs/api.md, "Moving spaces and
// organisations"), in the language of the page.

import { lang } from './index.ts'
import { tenantMovesEn } from './tenantMoves/en-US.ts'
import { tenantMovesZhCN } from './tenantMoves/zh-CN.ts'
import type { TenantMovesMessages } from './tenantMovesTypes.ts'

export type { TenantMovesMessages }
export const tmv: TenantMovesMessages = lang === 'en' ? tenantMovesEn : tenantMovesZhCN
