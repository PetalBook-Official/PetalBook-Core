import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Download, Loader2, type LucideIcon } from 'lucide-react'
import { ApiError, exportUrl } from '@/api/client'
import { useSpaceApi, useSpaceId } from '@/api/hooks'
import type { ExportFormat, ExportPlan, ExportScope } from '@/api/types'
import { Button } from '@/components/ui/button'
import { failureText } from '@/lib/failure'
import { formatBytes } from '@/lib/bytes'
import { t } from '@/i18n'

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
  | { kind: 'problem'; format: ExportFormat; text: string }

// What the person is told of an export that cannot be downloaded: the plan said so, or the call failed.
function problemText(e: unknown, scope: ExportScope): string {
  if (e instanceof ApiError) {
    if (e.code === 'export_forbidden') return t.exporting.forbidden
    if (e.status === 429) return t.exporting.busy
    if (e.status === 404 && 'folder' in scope) return t.exporting.empty
  }
  return t.fmt.labeled(t.exporting.failed, failureText(e))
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
}: {
  scope: ExportScope
  options: ExportOption[]
  label: string
  children?: ReactNode
}) {
  const space = useSpaceId()
  const api = useSpaceApi()
  const [state, setState] = useState<State>({ kind: 'idle' })
  // The newest choice is the one that counts: an answer that comes after another choice is dropped.
  const latest = useRef<AbortController | null>(null)
  useEffect(() => () => latest.current?.abort(), [])

  const choose = async (format: ExportFormat) => {
    latest.current?.abort()
    const ctl = new AbortController()
    latest.current = ctl
    setState({ kind: 'planning', format })
    try {
      const plan = await api.exportPlan(scope, format, ctl.signal)
      if (ctl.signal.aborted) return
      if (plan.mode !== 'stream') {
        setState({ kind: 'problem', format, text: t.exporting.tooLarge(plan.files) })
        return
      }
      setState({ kind: 'ready', format, plan, href: exportUrl(space, scope, format) })
    } catch (e) {
      if (ctl.signal.aborted) return
      setState({ kind: 'problem', format, text: problemText(e, scope) })
    }
  }

  const picked = state.kind === 'idle' ? null : state.format
  return (
    <div className="grid gap-3" data-slot="export-choices">
      <ul aria-label={label} className="flex flex-col gap-2">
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
      <div role="status" aria-live="polite" data-slot="export-status" className="min-w-0 text-sm empty:hidden">
        {state.kind === 'planning' && <p className="text-muted-foreground">{t.exporting.planning}</p>}
        {state.kind === 'problem' && (
          <p
            className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive"
            role="alert"
          >
            {state.text}
          </p>
        )}
        {state.kind === 'ready' && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-muted/40 px-3 py-2">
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
  onChoose,
}: {
  icon: LucideIcon
  label: string
  hint: string
  selected?: boolean
  busy?: boolean
  onChoose: () => void
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onChoose}
        data-choice={label}
        aria-pressed={selected || undefined}
        className="flex min-h-14 w-full items-center gap-3 rounded-lg border px-3 py-2 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 aria-pressed:border-primary aria-pressed:bg-muted touch-hit-y"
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
      </button>
    </li>
  )
}
