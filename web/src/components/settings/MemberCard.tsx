// The box a list of the members page stands in, and what its rows are.

import type { ReactNode } from 'react'
import { CARD_EDGE } from '@/lib/density'

export const MEMBER_ROW = 'min-h-14 py-1'

export function MemberCard({ children }: { children: ReactNode }) {
  return <div className={`@container min-w-0 rounded-lg border p-3 ${CARD_EDGE}`}>{children}</div>
}
