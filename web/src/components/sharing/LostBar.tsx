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
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-warning/30 bg-warning/10 px-4 py-2 text-sm"
    >
      <Lock aria-hidden="true" className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 basis-48 font-medium">{says}</span>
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
