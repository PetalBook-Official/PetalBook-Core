import { createContext, useContext, useId, useState, type ReactNode } from 'react'
import { Check, Copy, ExternalLink, ListOrdered, Wrench } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { tgd } from '@/i18n/guide'
import { Reveal, useOpening } from '@/components/ui/motion'
import { inShell } from '@/lib/shell'
import { leadsElsewhere } from '@/lib/publicAddress'

// One way to set up what needs steps outside PetalBook: numbered steps with the current one open, back and next,
// values to copy and paste elsewhere, links that open in a new tab, and at the end a test of the connection. The
// plain form of the same setting stays one click away ("Advanced: fill in directly"), for people who know the values.

export interface GuideStepDef {
  id: string
  title: string
  // What to do, in plain words.
  body: ReactNode
  // Where to do it: pages of the other service, opened in a new tab.
  links?: { label: string; href: string }[]
  // What to paste over there.
  copy?: { label: string; value: string }[]
  // Controls of this step that are PetalBook's own (a field to fill in).
  children?: ReactNode
  // Whether the next step may be opened; `hint` says what is missing.
  ready?: boolean
  hint?: string
  // The test of the connection, on the step that ends the guide.
  test?: { run: () => Promise<{ ok: boolean; message?: string }> }
  // Whether the step is done outside PetalBook (says so under its title).
  outside?: boolean
  // Called when Next is pressed on this step.
  onNext?: () => void
}

const Way = createContext<(() => void) | null>(null)
// What stands at the start of the row that leads to the other view (a way out of the whole step), see GuideSwitch.
const Lead = createContext<ReactNode>(null)

export function Guide({
  title,
  intro,
  steps,
  finish,
  onAdvanced,
  bare = false,
  place,
}: {
  title: string
  intro?: string
  steps: GuideStepDef[]
  // What the last step ends with (a save), where the guide is not only advice.
  finish?: { label: string; onClick: () => void; pending?: boolean; disabled?: boolean }
  onAdvanced?: () => void
  // In a dialog that has its name already: no box and no heading of its own.
  bare?: boolean
  // The step it is at, for a guide whose place outlives it (lib/kept).
  place?: [number, (at: number) => void]
}) {
  const own = useState(0)
  const [at, setAt] = place ?? own
  const headingId = useId()
  const way = useContext(Way)
  const lead = useContext(Lead)
  const advanced = onAdvanced ?? way
  const last = steps.length - 1
  const i = Math.min(at, last)
  const count = (
    <p className="text-xs text-muted-foreground" aria-live="polite">
      {tgd.stepOf(i + 1, steps.length)}
    </p>
  )
  const direct = advanced && (
    <Button type="button" variant="ghost" size="sm" onClick={advanced}>
      <Wrench aria-hidden="true" />
      {tgd.advanced}
    </Button>
  )
  return (
    <section
      aria-label={bare ? title : undefined}
      aria-labelledby={bare ? undefined : headingId}
      className={`grid gap-4 @container ${bare ? '' : 'rounded-lg border p-4'}`}
    >
      {bare && lead ? (
        <>
          <LeadRow lead={lead} end={direct} />
          {count}
        </>
      ) : bare ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {count}
          {direct}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h4 id={headingId} className="text-sm font-semibold">
                {title}
              </h4>
              {intro && <p className="mt-0.5 text-xs text-muted-foreground">{intro}</p>}
            </div>
            {direct}
          </div>
          {count}
        </>
      )}
      <ol aria-label={tgd.steps} className="grid gap-3">
        {steps.map((s, n) => (
          <li
            key={s.id}
            aria-current={n === i ? 'step' : undefined}
            data-step={s.id}
            className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3"
          >
            <span
              aria-hidden="true"
              className={`flex size-7 items-center justify-center rounded-full border text-xs font-medium ${
                n < i
                  ? 'border-primary bg-primary text-primary-foreground'
                  : n === i
                    ? 'border-primary text-primary'
                    : 'text-muted-foreground'
              }`}
            >
              {n < i ? <Check className="size-3.5" /> : n + 1}
            </span>
            <div className="min-w-0">
              {n < i ? (
                <button
                  type="button"
                  className="min-h-7 touch-hit-y text-left text-sm font-medium underline-offset-4 hover:underline"
                  title={tgd.edit}
                  onClick={() => setAt(n)}
                >
                  {s.title}
                </button>
              ) : (
                <p className={`flex min-h-7 items-center text-sm font-medium ${n > i ? 'text-muted-foreground' : ''}`}>
                  {s.title}
                </p>
              )}
              {/* The step that is left closes as the next one opens. */}
              <Reveal open={n === i}>
                {n === i && (
                  <StepBody
                    s={s}
                    back={n > 0 ? () => setAt(n - 1) : undefined}
                    next={
                      n < last
                        ? () => {
                            s.onNext?.()
                            setAt(n + 1)
                          }
                        : undefined
                    }
                    finish={n === last ? finish : undefined}
                  />
                )}
              </Reveal>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

// Both ends are ghost buttons: each is drawn out by its own padding, so the words stand at the edges of the text.
function LeadRow({ lead, end }: { lead: ReactNode; end: ReactNode }) {
  return (
    <div className="-mx-2 flex flex-wrap items-center gap-x-2">
      {lead}
      <span className="ml-auto">{end}</span>
    </div>
  )
}

function StepBody({
  s,
  back,
  next,
  finish,
}: {
  s: GuideStepDef
  back?: () => void
  next?: () => void
  finish?: { label: string; onClick: () => void; pending?: boolean; disabled?: boolean }
}) {
  const ready = s.ready !== false
  return (
    <div className="mt-1 grid grid-cols-1 gap-3">
      <div className="grid grid-cols-1 gap-2 text-sm break-words text-muted-foreground">{s.body}</div>
      {s.outside !== undefined && (
        <p className="text-xs text-muted-foreground">{s.outside ? tgd.outside : tgd.inside}</p>
      )}
      {s.links && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {s.links.map((l) => (
            <li key={l.href} className="max-w-full">
              <a
                href={l.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-7 max-w-full touch-hit-y items-center gap-1 text-sm [overflow-wrap:anywhere] underline underline-offset-4"
              >
                {l.label}
                <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
                {inShell() ? (
                  leadsElsewhere(l.href) && <span className="sr-only">{tgd.newTabInApp}</span>
                ) : (
                  <span className="sr-only">{tgd.newTab}</span>
                )}
              </a>
            </li>
          ))}
        </ul>
      )}
      {s.copy && (
        <ul className="grid gap-2">
          {s.copy.map((c) => (
            <li key={c.label}>
              <CopyValue label={c.label} value={c.value} />
            </li>
          ))}
        </ul>
      )}
      {s.children}
      {s.test && <TestRun run={s.test.run} />}
      {!ready && s.hint && <p className="text-xs text-muted-foreground">{s.hint}</p>}
      <div className="flex flex-wrap gap-2">
        {back && (
          <Button type="button" variant="outline" onClick={back}>
            {tgd.back}
          </Button>
        )}
        {next && (
          <Button type="button" disabled={!ready} onClick={next}>
            {tgd.next}
          </Button>
        )}
        {finish && (
          <Button
            type="button"

            busy={finish.pending && finish.label}
            disabled={!ready || finish.disabled}
            onClick={finish.onClick}
          >
            {finish.label}
          </Button>
        )}
      </div>
    </div>
  )
}

// A value to paste somewhere else, with a button that copies it.
export function CopyValue({ label, value }: { label: string; value: string }) {
  const copy = () =>
    navigator.clipboard.writeText(value).then(
      () => toast.success(tgd.copied),
      () => toast.error(tgd.copyFailed),
    )
  return (
    <div className="grid gap-1">
      <span className="text-xs font-medium">{label}</span>
      <div className="flex min-w-0 items-center gap-2 rounded-lg border bg-muted/40 py-1 pr-1 pl-2.5">
        <code className="min-w-0 flex-1 font-mono text-xs break-all">{value}</code>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={tgd.copyOf(label)}
          title={tgd.copy}
          onClick={() => void copy()}
        >
          <Copy aria-hidden="true" />
        </Button>
      </div>
    </div>
  )
}

function TestRun({ run }: { run: () => Promise<{ ok: boolean; message?: string }> }) {
  const [state, setState] = useState<{ pending: boolean; ok?: boolean; message?: string }>({ pending: false })
  const go = () => {
    setState({ pending: true })
    run().then(
      (r) => setState({ pending: false, ok: r.ok, message: r.message }),
      (e: unknown) => setState({ pending: false, ok: false, message: e instanceof Error ? e.message : undefined }),
    )
  }
  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button
          type="button"
          variant="outline"

          busy={state.pending && tgd.testing}
          onClick={go}
        >
          {tgd.test}
        </Button>
      </div>
      <Reveal open={state.ok === true}>
        <p role="status" className="text-sm">
          {tgd.testOk}
          {state.message ? ` ${state.message}` : ''}
        </p>
      </Reveal>
      <Reveal open={state.ok === false}>
        <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive">
          {tgd.testFailed}
          {state.message ? ` ${state.message}` : ''}
        </p>
      </Reveal>
    </div>
  )
}

const Back = createContext<(() => void) | null>(null)

// The way back from the plain form to the guide. GuideSwitch puts it above the form; a form that has a section of its
// own (so the button belongs inside it) sets `inline` on the switch and places this itself.
export function UseGuideButton() {
  const back = useContext(Back)
  const lead = useContext(Lead)
  if (!back) return null
  const button = (
    <Button type="button" variant="ghost" size="sm" onClick={back}>
      <ListOrdered aria-hidden="true" />
      {tgd.useGuide}
    </Button>
  )
  // The pair of the guide's way to the form: at the same end of the row, with a mark of its own.
  return lead ? <LeadRow lead={lead} end={button} /> : <div className="flex justify-end">{button}</div>
}

// The guide, or the plain form of the same setting: the guide offers the way to the form, the form the way back.
export function GuideSwitch({
  initial,
  guide,
  form,
  inline = false,
  way,
  lead,
}: {
  initial: 'guide' | 'form'
  guide: ReactNode
  form: ReactNode
  inline?: boolean
  // Which of the two it is, for a choice that outlives it (lib/kept).
  way?: ['guide' | 'form', (way: 'guide' | 'form') => void]
  // Shares the row of the way between the two, at its start. Only a `bare` guide draws it.
  lead?: ReactNode
}) {
  const own = useState(initial)
  const [mode, setMode] = way ?? own
  const root = useOpening<HTMLDivElement>(mode)
  return (
    <div ref={root}>
      <Lead.Provider value={lead}>
        {mode === 'guide' ? (
          <Way.Provider value={() => setMode('form')}>{guide}</Way.Provider>
        ) : (
          <Back.Provider value={() => setMode('guide')}>
            {inline ? (
              form
            ) : (
              <div className="grid gap-3">
                <UseGuideButton />
                {form}
              </div>
            )}
          </Back.Provider>
        )}
      </Lead.Provider>
    </div>
  )
}
