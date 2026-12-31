import { useState } from 'react'
import { Check, Copy, Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { tsh } from '@/i18n/sharing'

// Over a page whose access went away. `text` is what was typed and not saved, when there is such a thing.
// `says`: another sentence, for access that went away in part.
export function LostBar({ text, says = tsh.lost }: { text: (() => string) | null; says?: string }) {
  return (
    <div
      role="status"
      data-slot="lost-access-bar"
      // In a narrow window a card of one row, in line with the bar's buttons above it.
      className="flex min-w-0 items-center gap-x-3 bg-warning/10 px-4 py-2 text-sm max-md:mx-4 max-md:my-2 max-md:rounded-2xl max-md:px-3 md:border-b md:border-warning/30"
    >
      <Lock aria-hidden="true" className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 font-medium wrap-anywhere">{says}</span>
      {text && <CopyText text={text} size="sm" />}
    </div>
  )
}

export function CopyText({ text, size = 'default' }: { text: () => string; size?: 'sm' | 'default' }) {
  const [copied, setCopied] = useState(false)
  const Icon = copied ? Check : Copy
  return (
    <Button
      type="button"
      variant="outline"
      size={size}
      onClick={() => void navigator.clipboard?.writeText(text()).then(() => setCopied(true))}
    >
      <Icon key={String(copied)} aria-hidden="true" className="pb-fade" />
      {copied ? tsh.textCopied : tsh.copyText}
    </Button>
  )
}
