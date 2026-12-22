import { Building2 } from 'lucide-react'
import { Logo } from '@/components/brand/Logo'
import { ProviderIcon, presetOf } from '@/components/auth/ProviderIcon'
import { Button } from '@/components/ui/button'
import { ts } from '@/i18n/signin'
import type { Destination } from './going'

// PetalBook's mark and the destination's, with a short run between them.
export function GoingMark({ icon, org }: Destination) {
  return (
    <div className="flex items-center gap-4" aria-hidden="true">
      <span data-carry="mark">
        <Logo className="size-10 rounded-xl" />
      </span>
      <span className="h-0.5 w-20 overflow-hidden rounded-full bg-brand/20">
        <span className="pb-going block h-full w-8 rounded-full bg-brand" />
      </span>
      <span className="flex size-10 items-center justify-center rounded-xl border bg-background">
        {org && presetOf(icon) === '' ? (
          <Building2 className="size-5" />
        ) : (
          <ProviderIcon icon={icon} color className="size-5" />
        )}
      </span>
    </div>
  )
}

// The one action while the browser is on its way.
export function GoingCancel({ onCancel }: { onCancel: () => void }) {
  return (
    <Button type="button" variant="outline" size="lg" onClick={onCancel}>
      {ts.login.goingCancel}
    </Button>
  )
}
