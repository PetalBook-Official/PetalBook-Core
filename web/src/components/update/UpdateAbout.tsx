import { ExternalLink, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Reveal, Swap } from '@/components/ui/motion'
import { checkForUpdate, downloadUpdate, MANUAL_URL, useUpdate, type UpdateState } from '@/lib/appUpdate'
import { absoluteTime } from '@/lib/time'
import { lang } from '@/i18n'
import { tup } from '@/i18n/update'
import { RestartControls } from './RestartControls'

type View = 'checking' | 'downloading' | 'ready' | 'metered' | 'tell' | 'problem' | 'available' | 'latest' | 'never'

function viewOf(s: UpdateState, looking: boolean): View {
  // A version that is ready stays while a newer one is looked for or fetched.
  if (s.step === 'ready') return 'ready'
  if (looking || s.step === 'checking') return 'checking'
  if (s.step === 'downloading') return 'downloading'
  // A version that is known stays offered when a later look fails.
  if (s.problem && s.step !== 'available') return 'problem'
  if (s.step === 'available') return s.mode === 'tell' ? 'tell' : s.metered ? 'metered' : 'available'
  return s.checkedAt === null ? 'never' : 'latest'
}

const percent = (part: number) => new Intl.NumberFormat(lang, { style: 'percent' }).format(part)

function words(view: View, s: UpdateState): string {
  const next = s.next ?? ''
  if (view === 'ready') return tup.readyAbout(next)
  if (view === 'checking') return tup.checking
  if (view === 'downloading') return tup.downloading(next, percent(s.progress ?? 0))
  if (view === 'problem') return tup.problems[s.problem!]
  if (view === 'tell') return `${tup.available(next)}${lang.startsWith('zh') ? '' : ' '}${tup.tellOnly}`
  if (view === 'metered') return tup.metered(next)
  if (view === 'available') return tup.available(next)
  return view === 'latest' ? tup.upToDate : tup.neverChecked
}

function Link({ href, children }: { href: string; children: string }) {
  return (
    <Button variant="link" className="h-auto px-0" render={<a href={href} target="_blank" rel="noreferrer" />}>
      {children}
      <ExternalLink />
    </Button>
  )
}

// Settings, About, in a desktop app that updates itself.
export function UpdateAbout() {
  const { state, looking } = useUpdate()
  if (!state) return null
  const view = viewOf(state, looking)
  const lookFailed = view !== 'problem' && (state.step === 'available' && view !== 'checking' ? state.problem : null)
  const byHand = view === 'tell' || view === 'problem' || !!lookFailed
  return (
    <section data-slot="about-update" data-view={view} className="flex flex-col items-start gap-2">
      <Swap on={view} className="flex flex-col gap-1">
        <p role="status" className="text-sm">
          {words(view, state)}
        </p>
        {lookFailed && <p className="text-xs/4 text-muted-foreground">{tup.problems[lookFailed]}</p>}
        {state.returnedFrom && <p className="text-xs/4 text-muted-foreground">{tup.returned(state.returnedFrom)}</p>}
        {state.checkedAt !== null && (
          <p data-slot="update-checked" className="text-xs/4 text-muted-foreground tabular-nums">
            {tup.lastChecked(absoluteTime(new Date(state.checkedAt).toISOString()))}
          </p>
        )}
      </Swap>
      <Reveal open={view === 'downloading'} className="w-full">
        <div
          role="progressbar"
          aria-label={tup.progress}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round((state.progress ?? 0) * 100)}
          className="h-1.5 w-full max-w-64 overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-base ease-move motion-reduce:transition-none"
            style={{ width: `${Math.round((state.progress ?? 0) * 100)}%` }}
          />
        </div>
      </Reveal>
      {view === 'ready' ? (
        <RestartControls />
      ) : view === 'metered' ? (
        <Button data-slot="update-download" onClick={() => void downloadUpdate()}>
          {tup.download}
        </Button>
      ) : view === 'downloading' ? null : (
        <Button
          variant="outline"
          data-slot="update-check"
          busy={view === 'checking' && tup.checking}
          onClick={() => void checkForUpdate()}
        >
          <RefreshCw />
          {tup.check}
        </Button>
      )}
      {byHand && <Link href={MANUAL_URL}>{tup.manual}</Link>}
      {state.news && state.next && <Link href={state.news}>{tup.news}</Link>}
    </section>
  )
}
