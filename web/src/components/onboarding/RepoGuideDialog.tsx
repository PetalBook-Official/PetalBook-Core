import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { to } from '@/i18n/onboard'
import { useFadeUnder } from '@/lib/scrolledUnder'
import { RepoSteps } from './RepoSteps'

// The same steps, alone: from the help menu, and from "step by step" in the notice that says the space has to be connected.
export function RepoGuideDialog({ onClose }: { onClose: () => void }) {
  const head = useFadeUnder()
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent full data-slot="repo-guide" className="sm:max-w-lg">
        <div className="space-y-4 max-sm:pt-8 max-sm:in-data-window-controls:pt-0">
          <DialogTitle
            data-layer-head=""
            ref={head}
            className="pb-fade-under [--fade-ground:var(--popover)] sticky top-0 z-10 flex items-center bg-popover text-lg font-semibold"
          >
            {to.repo.title}
          </DialogTitle>
          <DialogDescription className="sr-only">{to.repo.title}</DialogDescription>
          <RepoSteps onNavigate={onClose} />
          <div className="flex justify-end">
            <Button variant="outline" onClick={onClose}>
              {to.repo.close}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
