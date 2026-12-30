import { Lock } from 'lucide-react'
import { t } from '@/i18n'

/** The line under the bar of a page that a newer version made (lib/pageFormat): why it cannot be edited. */
export function NewerFormatBar() {
  return (
    <div
      role="status"
      data-slot="newer-format"
      className="flex min-w-0 shrink-0 items-start gap-2 border-b bg-muted px-4 py-2 max-[359px]:px-3 text-sm text-muted-foreground"
    >
      <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1 break-words">{t.permissions.newerFormat}</p>
    </div>
  )
}
