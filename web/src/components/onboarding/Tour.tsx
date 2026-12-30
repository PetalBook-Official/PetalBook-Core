import { OverList } from '@/components/ui/layerHead'
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import {
  ArrowLeft,
  CheckCircle2,
  CopyPlus,
  FilePlus2,
  Monitor,
  PenLine,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
} from 'lucide-react'
import { RepositoryIcon } from '@/lib/placeIcons'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Steps } from '@/components/ui/motion'
import { SteadyLabel } from '@/components/ui/steady-label'
import { useQuickCapture } from '@/components/layout/QuickCapture'
import { shortcutText } from '@/components/editor/shortcuts'
import { useSearchDialog } from '@/components/search/SearchDialog'
import { useCoarsePointer } from '@/hooks/use-coarse-pointer'
import { useIsMobile } from '@/hooks/use-mobile'
import { tourSteps, type TourStep } from '@/lib/onboarding'
import { inPhoneApp } from '@/lib/shell'
import { adminPath } from '@/lib/urls'
import { to } from '@/i18n/onboard'
import { tk } from '@/i18n/kept'
import { answerKeep, letCopy } from '@/lib/keepAsked'
import { KeepSwitch } from './KeepSwitch'
import { useOpenSettings } from '@/components/settings/useSettings'
import { copyWords } from '@/components/places/CopyDialog'
import { copyAll, keepHere, type CopyAsked } from '@/lib/copyRun'
import { useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/api/hooks'
import { viewAsId } from '@/lib/viewAs'
import { CopyChoice } from './CopyAsk'
import { RepoSteps } from './RepoSteps'
import { ScrollDown } from '@/components/ui/scroll-down'

const ICONS: Record<TourStep, typeof Sparkles> = {
  welcome: Sparkles,
  device: Smartphone,
  copy: CopyPlus,
  page: FilePlus2,
  editor: PenLine,
  favorites: Star,
  search: Search,
  repo: RepositoryIcon,
  admin: ShieldCheck,
  done: CheckCircle2,
}

// The short tour of a first sign-in: a dialog of steps (full-screen on a phone), each with a line or two and, where
// there is something to try, a button that does it. It can be skipped at any step; however it ends, `onClose` says
// whether it was finished, and the caller remembers that.
export function Tour({
  admin,
  repo,
  personal = null,
  copy = null,
  onClose,
}: {
  admin: boolean
  repo: boolean
  // The personal space, where it is still to be asked whether this device keeps it.
  personal?: string | null
  // The pages of this device, where it is still to be asked whether they are copied to the account.
  copy?: CopyAsked | null
  onClose: (finished: boolean) => void
}) {
  const [i, setI] = useState(0)
  // (Known a moment after the start; the steps do not change once somebody has gone on.)
  const [offered, setOffered] = useState(personal)
  if (i === 0 && offered !== personal) setOffered(personal)
  const [asked, setAsked] = useState(copy)
  if (i === 0 && asked !== copy) setAsked(copy)
  const [keep, setKeep] = useState(true)
  const steps = tourSteps({ admin, repo, device: offered !== null, copy: asked !== null })
  // Going on from that step is the answer; the way back, and leaving the tour, are none (OnboardingHost).
  const [kept, setKept] = useState<boolean | null>(null)
  const [copies, setCopies] = useState(false)
  // Once it was begun it is not taken back here.
  const [copied, setCopied] = useState(false)
  const qc = useQueryClient()
  const openSettings = useOpenSettings()
  const openStorage = () => openSettings('storage')
  const goOn = () => {
    if (asked !== null && id === 'copy' && !copied) {
      if (copies) copyAll(qc, asked)
      else void keepHere(asked.who)
      setCopied(copies)
    }
    if (offered !== null && id === 'device' && keep !== kept) {
      if (kept === null) answerKeep(offered, keep, openStorage)
      else letCopy(offered, keep, openStorage)
      setKept(keep)
    }
    setI(i + 1)
  }
  const next = useRef<HTMLButtonElement>(null)
  const navigate = useNavigate()
  const capture = useQuickCapture()
  const search = useSearchDialog()
  const id = steps[i]
  // (The picture of the device: a phone's own, or a computer.)
  const Icon = id === 'device' && !inPhoneApp() ? Monitor : ICONS[id]
  const last = i === steps.length - 1
  const text = id === 'device' ? tk.offer : id === 'copy' ? copyWords(asked!.offer) : to.tour.steps[id]
  // On a phone, and on a touch screen, the steps speak of what is there.
  const phone = useIsMobile()
  const touch = useCoarsePointer()
  const here = phone ? to.tour.phone : touch ? to.tour.tablet : null
  // Where there is no account menu, the last step names the place the tour is opened from then. (A phone has "Me".)
  const noMenu = useSession().data?.mode !== 'accounts' || viewAsId() !== null
  // An action leaves the tour (it shows the thing itself): the tour counts as seen, and "Help" opens it again.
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
        full
        className="max-sm:px-6 max-sm:pb-5 sm:max-w-md motion-reduce:data-open:animate-none"
      >
        {/* A step travels under the edges of the dialog, not to a line inside them. */}
        <Steps
          step={id}
          depth={i}
          shift={64}
          className="-mx-4 flex h-full flex-col gap-4 overflow-x-clip px-4 max-sm:-mx-6 max-sm:px-6"
        >
          {/* On a phone the way back is an arrow at the top, so that the button below stays the same at every step. */}
          <div data-layer-head="" className="relative flex items-center max-sm:h-12 max-sm:justify-center">
            {i > 0 && (
              <Button
                variant="ghost"
                size="icon"
                aria-label={to.tour.back}
                className="absolute left-[max(-0.5rem,calc(var(--panel-l,0px)-0.5rem))] sm:hidden [&_svg]:size-5!"
                onClick={() => setI(i - 1)}
              >
                <ArrowLeft aria-hidden="true" />
              </Button>
            )}
            <p className="text-xs text-muted-foreground" data-slot="tour-progress" data-carry="progress">
              {to.tour.step(i + 1, steps.length)}
            </p>
          </div>
          <div key={id} data-slot="tour-step" className="flex flex-1 flex-col gap-3">
            <span aria-hidden className="flex size-10 items-center justify-center rounded-xl bg-brand/10 text-brand">
              <Icon className="size-5" />
            </span>
            <DialogTitle className="text-lg font-semibold">{text.title}</DialogTitle>
            {id === 'repo' ? (
              <>
                <OverList>
                  <DialogDescription>{to.tour.steps.repo.bodyAsked}</DialogDescription>
                </OverList>
                <ScrollDown className="max-h-[50svh] overscroll-contain">
                  <RepoSteps onNavigate={() => onClose(false)} />
                </ScrollDown>
              </>
            ) : (
              <DialogDescription className="text-sm leading-relaxed">
                {id === 'done' && noMenu && !phone
                  ? to.tour.doneAlone
                  : here && id in here
                    ? here[id as keyof typeof here]
                    : 'body' in text
                      ? typeof text.body === 'function'
                        ? text.body(shortcutText('Mod-k'))
                        : text.body
                      : ''}
              </DialogDescription>
            )}
            {id === 'copy' && <CopyChoice copy={copies} disabled={copied} onChange={setCopies} />}
            {id === 'device' && <KeepSwitch on={keep} onChange={setKeep} />}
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
                className={`h-1.5 rounded-full transition-[width,background-color] duration-slow ease-move motion-reduce:transition-none ${n === i ? 'w-6 bg-brand' : n < i ? 'w-1.5 bg-brand/50' : 'w-1.5 bg-border'}`}
              />
            ))}
          </div>
          <p inert={last} className={`text-xs text-muted-foreground max-sm:text-center ${last ? 'opacity-0' : ''}`}>
            {to.tour.skipHelp}
          </p>
          {/* On a phone the way on has the whole width, within reach of the thumb, and Skip is quiet under it. Wider, they
              are a dialog's usual row. */}
          <div className="flex items-center gap-2 max-sm:flex-col max-sm:gap-1" data-slot="tour-buttons">
            <Button
              variant="ghost"
              inert={last}
              className={`sm:mr-auto max-sm:order-last max-sm:min-h-12! max-sm:px-6 max-sm:text-base! max-sm:text-muted-foreground ${last ? 'opacity-0' : ''}`}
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
              data-carry="next"
              className="max-sm:min-h-12! max-sm:w-full max-sm:text-base!"
              onClick={() => (last ? onClose(true) : goOn())}
            >
              <SteadyLabel label={last ? to.tour.finish : to.tour.next} also={[to.tour.finish, to.tour.next]} />
            </Button>
          </div>
        </Steps>
      </DialogContent>
    </Dialog>
  )
}
