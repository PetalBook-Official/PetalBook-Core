import type { ComponentProps, ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'

// A severity or a state in the administration, in the status colours (index.css: danger, warning, success, info) and
// never the petal colour, which is the brand's. The colour is never alone: say what it means in the label, and give
// the badge an icon where the colour must not be the only cue.
export type StatusTone = 'danger' | 'warning' | 'info' | 'success' | 'neutral'

const VARIANT = {
  danger: 'danger',
  warning: 'warning',
  info: 'info',
  success: 'success',
  neutral: 'secondary',
} as const

export function StatusBadge({
  tone,
  icon: Icon,
  children,
  ...props
}: {
  tone: StatusTone
  icon?: LucideIcon
  children: ReactNode
} & Omit<ComponentProps<typeof Badge>, 'variant' | 'children'>) {
  return (
    <Badge variant={VARIANT[tone]} data-tone={tone} {...props}>
      {Icon && <Icon aria-hidden="true" />}
      {children}
    </Badge>
  )
}
