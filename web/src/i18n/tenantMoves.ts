// The words of moving spaces between organizations and merging organizations (docs/api.md, "Moving spaces and
// organizations"), in the language of the page.

import { pick } from './current.ts'
import { tenantMovesEn } from './tenantMoves/en-US.ts'
import { tenantMovesZhCN } from './tenantMoves/zh-CN.ts'
import type { TenantMovesMessages } from './tenantMovesTypes.ts'

export type { TenantMovesMessages }
export const tmv: TenantMovesMessages = pick({ 'en-US': tenantMovesEn, 'zh-CN': tenantMovesZhCN })
