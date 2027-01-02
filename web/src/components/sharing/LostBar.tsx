import { useState } from 'react'
import { Check, Copy, Lock } from 'lucide-react'
import { Notice } from '@/components/layout/Notice'
import { Button } from '@/components/ui/button'
import { tsh } from '@/i18n/sharing'

// Of a page whose access went away. `text` is what was typed and not saved, when there is such a thing.
// `says`: another sentence, for access that went away in part.
export function LostBar({
  open = true,
  text,
  says = tsh.lost,
}: {
  open?: boolean
  text: (() => string) | null
  says?: string
}) {
  const [copied, setCopied] = useState(false)
  return (
    <Notice
      open={open}
      kind="lost"
      tone="warning"
      slot="lost-access-bar"
      icon={<Lock />}
      text={says}
      actions={
        text
          ? [
              {
                label: copied ? tsh.textCopied : tsh.copyText,
                onClick: () => void navigator.clipboard?.writeText(text()).then(() => setCopied(true)),
              },
            ]
          : []
      }
    />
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
