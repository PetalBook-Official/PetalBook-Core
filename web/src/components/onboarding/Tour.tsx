import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import {
  ArrowLeft,
  CheckCircle2,
  FilePlus2,
  GitBranch,
  PenLine,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useQuickCapture } from '@/components/layout/QuickCapture'
import { useSearchDialog } from '@/components/search/SearchDialog'
import { tourSteps, type TourStep } from '@/lib/onboarding'
import { adminPath } from '@/lib/urls'
import { to } from '@/i18n/onboard'
import { RepoSteps } from './RepoSteps'

const ICONS: Record<TourStep, typeof Sparkles> = {
  welcome: Sparkles,
  page: FilePlus2,
  editor: PenLine,
  favorites: Star,
  search: Search,
  repo: GitBranch,
  admin: ShieldCheck,
  done: CheckCircle2,
}

// The short tour of a first sign-in: a dialog of steps (full-screen on a phone), each with a line or two and, where
// there is something to try, a button that does it. It can be skipped at any step; however it ends, `onClose` says
// whether it was finished, and the caller remembers that.
export function Tour({
  admin,
  repo,
  onClose,
}: {
  admin: boolean
  repo: boolean
  onClose: (finished: boolean) => void
}) {
  const steps = tourSteps({ admin, repo })
  const [i, setI] = useState(0)
  const next = useRef<HTMLButtonElement>(null)
  const navigate = useNavigate()
  const capture = useQuickCapture()
  const search = useSearchDialog()
  const id = steps[i]
  const Icon = ICONS[id]
  const last = i === steps.length - 1
  const text = to.tour.steps[id]
  // An action leaves the tour (it shows the thing itself): the tour counts as seen, and the help menu opens it again.
  const leave = (then: () => void) => {
    onClose(false)
    then()
  }
  const action: { label: string; run: () => void } | null =
    id === 'page' && 'action' in text
      ? { label: text.action, run: () => leave(() => capture.open()) }
      : id === 'search' && 'action' in text
        ? { label: text.action, run: () => leave(() => search.open()) }
        : id === 'admin' && 'action' in text
          ? { label: text.action, run: () => leave(() => navigate(adminPath('daily'))) }
          : null
  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent
        // Skip ends it; Escape and a press outside do too.
        showCloseButton={false}
        // Under a finger no button is marked before it is touched.
        initialFocus={() =>
          window.matchMedia('(pointer: coarse)').matches
            ? (next.current?.closest<HTMLElement>('[role="dialog"]') ?? true)
            : next.current
        }
        data-slot="tour"
        // Scrolls when the screen is shorter than the step (a phone held sideways), and keeps the buttons and the close
        // clear of the notch and the home bar.
        className="max-h-[100svh] overflow-y-auto overscroll-contain max-sm:top-0 max-sm:left-0 max-sm:h-svh max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:pt-[max(env(safe-area-inset-top),1rem)] max-sm:pr-[max(env(safe-area-inset-right),1.5rem)] max-sm:pb-[max(env(safe-area-inset-bottom),1.25rem)] max-sm:pl-[max(env(safe-area-inset-left),1.5rem)] sm:max-w-md motion-reduce:data-open:animate-none"
      >
        <div className="flex h-full flex-col gap-4">
          {/* On a phone the way back is an arrow at the top, so that the button below stays the same at every step. */}
          <div className="relative flex items-center max-sm:h-12 max-sm:justify-center">
            {i > 0 && (
              <Button
                variant="ghost"
                size="icon"
                aria-label={to.tour.back}
                className="absolute -left-2 animate-in duration-base fade-in-0 motion-reduce:animate-none sm:hidden [&_svg]:size-5!"
                onClick={() => setI(i - 1)}
              >
                <ArrowLeft aria-hidden="true" />
              </Button>
            )}
            <p className="text-xs text-muted-foreground" data-slot="tour-progress">
              {to.tour.step(i + 1, steps.length)}
            </p>
          </div>
          <div
            key={id}
            data-slot="tour-step"
            className="flex flex-1 flex-col gap-3 animate-in duration-base fade-in-0 slide-in-from-right-2 motion-reduce:animate-none"
          >
            <span aria-hidden className="flex size-10 items-center justify-center rounded-xl bg-brand/10 text-brand">
              <Icon className="size-5" />
            </span>
            <DialogTitle className="text-lg font-semibold">{text.title}</DialogTitle>
            {id === 'repo' ? (
              <>
                <DialogDescription>{to.tour.steps.repo.bodyAsked}</DialogDescription>
                <div className="max-h-[50svh] overflow-y-auto overscroll-contain">
                  <RepoSteps onNavigate={() => onClose(false)} />
                </div>
              </>
            ) : (
              <DialogDescription className="text-sm leading-relaxed">
                {'body' in text ? text.body : ''}
              </DialogDescription>
            )}
            {action && (
              <div>
                <Button variant="outline" onClick={action.run}>
                  {action.label}
                </Button>
              </div>
            )}
          </div>
          <div aria-hidden data-slot="tour-dots" className="flex gap-1.5 max-sm:justify-center">
            {steps.map((s, n) => (
              <span
                key={s}
                className={`h-1.5 rounded-full transition-all duration-slow motion-reduce:transition-none ${n === i ? 'w-6 bg-brand' : n < i ? 'w-1.5 bg-brand/50' : 'w-1.5 bg-border'}`}
              />
            ))}
          </div>
          <p className={`text-xs text-muted-foreground max-sm:text-center ${last ? 'invisible' : ''}`}>
            {to.tour.skipHelp}
          </p>
          {/* On a phone the way on has the whole width, within reach of the thumb, and Skip is quiet under it. Wider, they
              are a dialog's usual row. */}
          <div className="flex items-center gap-2 max-sm:flex-col max-sm:gap-1" data-slot="tour-buttons">
            <Button
              variant="ghost"
              className={`sm:mr-auto max-sm:order-last max-sm:h-12! max-sm:px-6 max-sm:text-base! max-sm:text-muted-foreground ${last ? 'invisible' : ''}`}
              onClick={() => onClose(false)}
            >
              {to.tour.skip}
            </Button>
            {i > 0 && (
              <Button variant="outline" className="max-sm:hidden" onClick={() => setI(i - 1)}>
                {to.tour.back}
              </Button>
            )}
            <Button
              ref={next}
              className="max-sm:h-12! max-sm:w-full max-sm:text-base!"
              onClick={() => (last ? onClose(true) : setI(i + 1))}
            >
              {last ? to.tour.finish : to.tour.next}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
