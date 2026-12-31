import type { ReactNode } from 'react'

// A named value of the audit drawer. `narrow`: inside another field, where the names take less room.
export function AuditField({ label, narrow, children }: { label: string; narrow?: boolean; children: ReactNode }) {
  return (
    <div
      className={`grid min-w-0 gap-0.5 sm:gap-3 ${narrow ? 'sm:grid-cols-[5rem_minmax(0,1fr)]' : 'sm:grid-cols-[7rem_minmax(0,1fr)]'}`}
    >
      <dt className="text-xs text-muted-foreground sm:pt-0.5">{label}</dt>
      <dd className="min-w-0 text-sm break-words">{children}</dd>
    </div>
  )
}
