import { useRef } from 'react'
import { useNavigate } from 'react-router'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { spaceUrls } from '@/lib/urls'
import { tg } from '@/i18n/manage'
import { ViewForm } from './ViewForm'
import { fitScreen } from './shared'

// From the administration: asks the reason, then opens the space with the view on.
export function ViewDialog({ space, name, onClose }: { space: string; name: string; onClose: () => void }) {
  const navigate = useNavigate()
  // Closing is refused while the reason is being sent: opened again it would offer it to be sent a second time.
  const sending = useRef(false)
  return (
    <Dialog open asks onOpenChange={(o) => !o && !sending.current && onClose()}>
      <DialogContent sheet className={`${fitScreen} sm:max-w-md`} data-slot="view-dialog">
        <DialogHeader>
          <DialogTitle>{tg.view.title(name)}</DialogTitle>
          <DialogDescription>{tg.view.gateHelp}</DialogDescription>
        </DialogHeader>
        <ViewForm
          space={space}
          name={name}
          onCancel={onClose}
          sending={sending}
          onStarted={() => {
            onClose()
            void navigate(spaceUrls(space).home())
          }}
        />
      </DialogContent>
    </Dialog>
  )
}
