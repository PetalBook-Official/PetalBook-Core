import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useOpenSettings } from '@/components/settings/useSettings'
import { tk } from '@/i18n/kept'
import { answerKeep } from '@/lib/keepAsked'
import { KeepSwitch } from './KeepSwitch'

// The step of the tour about this device, for who has done the tour elsewhere. Its button does what the switch says;
// closed in another way nothing is kept but the pages one opens. It is not asked again.
export function KeepOffer({ space }: { space: string | null }) {
  const [keep, setKeep] = useState(true)
  const openSettings = useOpenSettings()
  const go = useRef<HTMLButtonElement>(null)
  const leave = (chosen: boolean) => space !== null && answerKeep(space, chosen, () => openSettings('storage'))
  return (
    <Dialog open={space !== null} onOpenChange={(o) => !o && leave(false)}>
      <DialogContent
        sheet
        // Under a finger no button is marked before it is touched.
        initialFocus={() =>
          window.matchMedia('(pointer: coarse)').matches
            ? (go.current?.closest<HTMLElement>('[role="dialog"]') ?? true)
            : go.current
        }
        showCloseButton={false}
        data-slot="keep-offer"
        className="sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>{tk.offer.title}</DialogTitle>
          <DialogDescription>{tk.offer.body}</DialogDescription>
        </DialogHeader>
        <KeepSwitch on={keep} onChange={setKeep} />
        <DialogFooter>
          <Button ref={go} onClick={() => leave(keep)}>
            {tk.offer.done}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
