import { useId, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { copyWords } from '@/components/places/CopyDialog'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Radio } from '@/components/ui/radio'
import { tcp } from '@/i18n/copyPages'
import { copyAll, keepHere, showCopy, type CopyAsked } from '@/lib/copyRun'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'

// The step of the tour that asks whether the pages of this device are copied to the account, for who has done the tour
// elsewhere. Closed in another way than by its buttons, nothing is copied. It is not asked again.
export function CopyAsk({ asked }: { asked: CopyAsked }) {
  const qc = useQueryClient()
  const keep = useRef<HTMLButtonElement>(null)
  const words = copyWords(asked.offer)
  return (
    <Dialog open onOpenChange={(o) => !o && void keepHere(asked.who)}>
      <DialogContent
        // Under a finger no button is marked before it is touched.
        initialFocus={() =>
          window.matchMedia('(pointer: coarse)').matches
            ? (keep.current?.closest<HTMLElement>('[role="dialog"]') ?? true)
            : keep.current
        }
        showCloseButton={false}
        data-slot="copy-ask"
        className="sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle className="leading-snug">{words.title}</DialogTitle>
          <DialogDescription className="text-pretty [overflow-wrap:anywhere]">{words.body}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              copyAll(qc, asked)
              showCopy(true)
            }}
          >
            {tcp.copy}
          </Button>
          <Button ref={keep} onClick={() => void keepHere(asked.who)}>
            {tcp.keep}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// The same as a choice, in the tour.
export function CopyChoice({
  copy,
  disabled,
  onChange,
}: {
  copy: boolean
  disabled: boolean
  onChange: (copy: boolean) => void
}) {
  const name = useId()
  return (
    <div role="radiogroup" aria-label={tcp.title} className="grid gap-1 rounded-xl bg-muted/60 p-2 text-sm">
      {[false, true].map((on) => (
        <label
          key={String(on)}
          className={`${CHECK_LABEL} min-h-11 gap-x-3 px-2 ${disabled ? 'opacity-60' : 'cursor-pointer'}`}
        >
          <Radio
            name={name}
            className={CHECK_LINE}
            checked={copy === on}
            disabled={disabled}
            onChange={() => onChange(on)}
          />
          <span className="min-w-0 font-medium">{on ? tcp.copy : tcp.keep}</span>
        </label>
      ))}
    </div>
  )
}
