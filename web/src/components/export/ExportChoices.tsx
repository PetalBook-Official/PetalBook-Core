import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ChevronRight, Download, Loader2, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError, exportUrl } from '@/api/client'
import { useSpaceApi, useSpaceId } from '@/api/hooks'
import { useStartExportJob } from '@/api/myExports'
import type { ExportFormat, ExportPlan, ExportScope } from '@/api/types'
import { MY_EXPORTS_PATH } from '@/components/settings/sections'
import { useSettingsLink } from '@/components/settings/useSettings'
import { Button } from '@/components/ui/button'
import { failureText } from '@/lib/failure'
import { formatBytes } from '@/lib/bytes'
import { t } from '@/i18n'
import { tmx } from '@/i18n/myExports'
import { CARD_EDGE } from '@/lib/density'
import { Reveal, Swap } from '@/components/ui/motion'

export interface ExportOption {
  format: ExportFormat
  icon: LucideIcon
  label: string
  hint: string
}

type State =
  | { kind: 'idle' }
  | { kind: 'planning'; format: ExportFormat }
  | { kind: 'ready'; format: ExportFormat; plan: ExportPlan; href: string }
  | { kind: 'problem'; format: ExportFormat; text: string; mine?: boolean }
  // Over the limits of a download: it can be made in the background (a folder or the space, as md or site).
  | { kind: 'job'; format: 'md' | 'site'; plan: ExportPlan }
  | { kind: 'starting'; format: 'md' | 'site'; plan: ExportPlan }
  | { kind: 'started'; format: 'md' | 'site' }

// What the person is told of an export that cannot be downloaded: the plan said so, or the call failed.
export function problemText(e: unknown, scope: ExportScope): string {
  if (e instanceof ApiError) {
    if (e.code === 'export_forbidden') return t.exporting.forbidden
    if (e.status === 429) return t.exporting.busy
    if (e.status === 404 && 'folder' in scope) return t.exporting.empty
  }
  return t.fmt.labeled(t.exporting.failed, failureText(e))
}

// What the person is told when the background export could not be started; `mine` says My exports is where to deal with it
// (they have as many as they may, or as many being made).
function jobProblem(e: unknown, scope: ExportScope): { text: string; mine: boolean } {
  if (e instanceof ApiError) {
    if (e.code === 'export_pending' || e.code === 'export_limit') return { text: e.message, mine: true }
    if (e.code === 'insufficient_storage') return { text: e.message, mine: false }
  }
  return { text: problemText(e, scope), mine: false }
}

// The ways to export one thing (a page, a folder or the space), as a list of choices with what comes of the one picked
// below it. A choice asks the server for the plan first, so that an export that is too large, not allowed or not
// possible now is said in place; when it can be made, the download is a plain link (`<a href download>`, never fetched
// into memory), which the person presses: a browser lets a download start from a tap on a link and not from code that
// ran after a wait. `children` are further choices of the same list (print).
export function ExportChoices({
  scope,
  options,
  label,
  children,
  onLeave,
}: {
  scope: ExportScope
  options: ExportOption[]
  label: string
  children?: ReactNode
  // Run when a link to My exports is followed: the dialog that holds the choices closes.
  onLeave?: () => void
}) {
  const space = useSpaceId()
  const api = useSpaceApi()
  const [state, setState] = useState<State>({ kind: 'idle' })
  // The newest choice is the one that counts: an answer that comes after another choice is dropped.
  const latest = useRef<AbortController | null>(null)
  // Whether the choices are still there to say what came of the background export.
  const shown = useRef(false)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
      latest.current?.abort()
    }
  }, [])

  const start = useStartExportJob(space)
  const background = (format: 'md' | 'site', plan: ExportPlan) => {
    if (!('folder' in scope)) return
    setState({ kind: 'starting', format, plan })
    // The promise, not callbacks of `mutate`: those are dropped once the dialog is closed, and a refusal has to be told all
    // the same, or the person believes the export is being made.
    start.mutateAsync({ folder: scope.folder, format }).then(
      () => shown.current && setState({ kind: 'started', format }),
      (e: unknown) => {
        const problem = jobProblem(e, scope)
        if (shown.current) setState({ kind: 'problem', format, ...problem })
        else toast.error(problem.text)
      },
    )
  }

  const choose = async (format: ExportFormat) => {
    latest.current?.abort()
    const ctl = new AbortController()
    latest.current = ctl
    setState({ kind: 'planning', format })
    try {
      const plan = await api.exportPlan(scope, format, ctl.signal)
      if (ctl.signal.aborted) return
      if (plan.mode !== 'stream') {
        // A page is never made in the background: only a folder or the space, as Markdown or a site.
        if ('folder' in scope && format !== 'html') setState({ kind: 'job', format, plan })
        else setState({ kind: 'problem', format, text: t.exporting.tooLarge(plan.files) })
        return
      }
      setState({ kind: 'ready', format, plan, href: exportUrl(space, scope, format) })
    } catch (e) {
      if (ctl.signal.aborted) return
      setState({ kind: 'problem', format, text: problemText(e, scope) })
    }
  }

  const toExports = useSettingsLink()

  const picked = state.kind === 'idle' ? null : state.format
  return (
    <div className="flex flex-col" data-slot="export-choices">
      <ul aria-label={label} className="flex flex-col gap-(--press-gap)">
        {options.map((o) => (
          <Choice
            key={o.format}
            icon={o.icon}
            label={o.label}
            hint={o.hint}
            selected={picked === o.format}
            busy={state.kind === 'planning' && state.format === o.format}
            onChoose={() => void choose(o.format)}
          />
        ))}
        {children}
      </ul>
      <div role="status" aria-live="polite" data-slot="export-status" className="min-w-0 text-sm">
        <Reveal open={state.kind !== 'idle'}>
          <Swap on={state.kind === 'starting' ? 'job' : state.kind} className="pt-3">
            {state.kind === 'planning' && <p className="pb-late text-muted-foreground">{t.exporting.planning}</p>}
            {state.kind === 'problem' && (
              <p
                className={`rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive ${CARD_EDGE}`}
                role="alert"
              >
                {state.text}
                {state.mine && (
                  <>
                    {' '}
                    <Link
                      to={MY_EXPORTS_PATH}
                      {...toExports}
                      onClick={onLeave}
                      className="underline underline-offset-4"
                    >
                      {tmx.job.manage}
                    </Link>
                  </>
                )}
              </p>
            )}
            {(state.kind === 'job' || state.kind === 'starting') && (
              <div
                className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-muted/40 px-3 py-2 ${CARD_EDGE}`}
                data-slot="export-job"
              >
                <p className="basis-full text-muted-foreground">
                  {tmx.job.intro(state.plan.files, formatBytes(state.plan.bytes))}
                </p>
                {/* What it says of itself before its button is the only question asked before it is made. */}
                <p className="basis-full text-muted-foreground">{tmx.job.where(state.plan.days)}</p>
                <Button
                  busy={state.kind === 'starting' && tmx.job.starting}
                  data-export-background
                  onClick={() => background(state.format, state.plan)}
                >
                  {tmx.job.button}
                </Button>
              </div>
            )}
            {state.kind === 'started' && (
              <div
                className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-muted/40 px-3 py-2 ${CARD_EDGE}`}
                data-slot="export-started"
              >
                <p className="min-w-0 flex-1 text-muted-foreground">{tmx.job.started}</p>
                <Link
                  to={MY_EXPORTS_PATH}
                  {...toExports}
                  onClick={onLeave}
                  className="text-primary underline underline-offset-4 touch-hit-y"
                >
                  {tmx.job.open}
                </Link>
              </div>
            )}
            {state.kind === 'ready' && (
              <div
                className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-muted/40 px-3 py-2 ${CARD_EDGE}`}
              >
                <p className="min-w-0 flex-1 text-muted-foreground">
                  {t.exporting.ready(state.plan.files, formatBytes(state.plan.bytes))}
                </p>
                <Button render={<a href={state.href} download data-export-download />}>
                  <Download aria-hidden="true" />
                  {t.exporting.download}
                </Button>
                <p className="basis-full text-xs text-muted-foreground">{t.exporting.downloadHint}</p>
              </div>
            )}
          </Swap>
        </Reveal>
      </div>
    </div>
  )
}

export function Choice({
  icon: Icon,
  label,
  hint,
  selected,
  busy,
  opens,
  onChoose,
}: {
  icon: LucideIcon
  label: string
  hint: string
  selected?: boolean
  busy?: boolean
  // It leads to a step of its own.
  opens?: boolean
  // `at`: what was pressed, for what opens beside it.
  onChoose: (at: HTMLElement) => void
}) {
  return (
    <li>
      <button
        type="button"
        onClick={(e) => onChoose(e.currentTarget)}
        data-choice={label}
        aria-pressed={selected || undefined}
        className={`flex min-h-14 w-full items-center gap-3 rounded-lg border px-3 py-2 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:border-primary aria-pressed:bg-muted touch-hit-y ${CARD_EDGE}`}
      >
        {busy ? (
          <Loader2 className="size-5 shrink-0 animate-spin" aria-hidden="true" />
        ) : (
          <Icon className="size-5 shrink-0" aria-hidden="true" />
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-medium">{label}</span>
          <span className="text-xs text-muted-foreground">{hint}</span>
        </span>
        {opens && <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
      </button>
    </li>
  )
}
