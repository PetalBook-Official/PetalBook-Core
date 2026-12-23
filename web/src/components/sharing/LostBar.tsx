import { useState } from 'react'
import { Check, Copy, Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { tsh } from '@/i18n/sharing'

// Over a page whose access went away. `text` is what was typed and not saved, when there is such a thing.
export function LostBar({ text }: { text: (() => string) | null }) {
  const [copied, setCopied] = useState(false)
  const Icon = copied ? Check : Copy
  return (
    <div
      role="status"
      data-slot="lost-access-bar"
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-warning/30 bg-warning/10 px-4 py-2 text-sm"
    >
      <Lock aria-hidden="true" className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 basis-48 font-medium">{tsh.lost}</span>
      {text && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void navigator.clipboard?.writeText(text()).then(() => setCopied(true))}
        >
          <Icon key={String(copied)} aria-hidden="true" className="pb-fade" />
          {copied ? tsh.textCopied : tsh.copyText}
        </Button>
      )}
    </div>
  )
}
