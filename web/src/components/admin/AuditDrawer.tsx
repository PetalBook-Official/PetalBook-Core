import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Check, Copy } from 'lucide-react'
import type { AuditItem } from '@/api/types'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { adminTenantPath } from '@/lib/urls'
import { zonedTime } from '@/lib/time'
import { tsec } from '@/i18n/security'
import { tcl } from '@/i18n/clients'
import { StatusBadge } from './StatusBadge'
import {
  actorOf,
  type ActorView,
  auditTone,
  categoryLabel,
  clientOfDetail,
  isSigninKind,
  kindLabel,
  orgOf,
  shortId,
  targetOf,
} from './auditView'

const ta = tsec.audit
const td = ta.drawer
const NO_ORGS: ReadonlyMap<string, string> = new Map()

// An organization by its name, as a link to its page; a row it is in does not open as well.
export function OrgLink({ id, name }: { id: string; name: string }) {
  return (
    <Link
      to={adminTenantPath(id)}
      onClick={(e) => e.stopPropagation()}
      className="rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {name}
    </Link>
  )
}

// An identifier shortened (the whole one is its tooltip), with a button that copies the whole.
function ShortId({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <code className="font-mono text-xs" title={value}>
        {shortId(value)}
      </code>
      <CopyButton label={label} value={value} />
    </span>
  )
}

// A value with a button that copies it: the button says "Copied" for a moment. Where the browser will not copy (no
// permission), the value is still there to select.
function CopyButton({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value)
      setDone(true)
      window.setTimeout(() => setDone(false), 1500)
    } catch {
      // Select it by hand.
    }
  }
  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="shrink-0"
        aria-label={td.copy(label)}
        onClick={() => void copy()}
      >
        {done ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      </Button>
      <span role="status" className="sr-only">
        {done ? td.copied : ''}
      </span>
    </>
  )
}

function Copyable({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <code className="min-w-0 flex-1 rounded-md bg-muted px-2 py-1.5 text-xs break-all select-all">{value}</code>
      <CopyButton label={label} value={value} />
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-0.5 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-3">
      <dt className="text-xs text-muted-foreground sm:pt-0.5">{label}</dt>
      <dd className="min-w-0 text-sm break-words">{children}</dd>
    </div>
  )
}

// A row of the log with everything it holds: the fields, the detail as formatted JSON, the identifiers with a copy
// button, and the quick filters ("only this actor", "only this target") that narrow the log to it.
export function AuditDrawer({
  row,
  names,
  orgs = NO_ORGS,
  link = false,
  onClose,
  onOnly,
}: {
  row: AuditItem | null
  names: ReadonlyMap<string, string>
  // The organizations' names by id, and whether one is linked to its page.
  orgs?: ReadonlyMap<string, string>
  link?: boolean
  onClose: () => void
  onOnly: (f: { actor: string } | { user: string }) => void
}) {
  // The sheet closes with the row still drawn (it fades), so what was open is kept until the next one.
  const [shown, setShown] = useState<AuditItem | null>(null)
  if (row && row !== shown) setShown(row)
  const r = row ?? shown
  const tone = r ? auditTone(r) : 'neutral'
  const target = r ? targetOf(r, orgs) : ''
  const org = r && link ? orgOf(r) : ''
  const actor: ActorView = r ? actorOf(r, names) : { kind: 'none', text: '' }
  const hasDetail = r !== null && Object.keys(r.detail ?? {}).length > 0
  return (
    <Sheet open={row !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="right"
        data-slot="audit-drawer"
        className="w-full gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md"
      >
        {r && (
          <>
            <SheetHeader className="gap-1 border-b p-4 pr-14">
              <SheetTitle className="text-base leading-snug">{kindLabel(r.kind)}</SheetTitle>
              <SheetDescription>{td.description}</SheetDescription>
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {tone === 'danger' && <StatusBadge tone="danger">{ta.toneDanger}</StatusBadge>}
                {tone === 'warning' && <StatusBadge tone="warning">{ta.toneWarning}</StatusBadge>}
              </div>
            </SheetHeader>
            <div
              className="grid min-h-0 flex-1 scroll-gutter content-start gap-5 overflow-y-auto overscroll-contain p-4"
              data-slot="audit-drawer-body"
            >
              <section aria-label={td.fields}>
                <dl className="grid gap-3">
                  <Field label={ta.columns.time}>
                    <time dateTime={r.at}>{zonedTime(r.at)}</time>
                  </Field>
                  <Field label={ta.columns.actor}>
                    {actor.kind === 'id' && r.actor ? (
                      <ShortId label={td.actorId} value={r.actor} />
                    ) : (
                      <span title={actor.title}>{actor.text}</span>
                    )}
                  </Field>
                  <Field label={ta.columns.target}>
                    {org && target ? (
                      <OrgLink id={org} name={target} />
                    ) : target ? (
                      target
                    ) : r.user && !isSigninKind(r.kind) ? (
                      <ShortId label={td.targetId} value={r.user} />
                    ) : (
                      ta.noPerson
                    )}
                  </Field>
                  <Field label={ta.columns.category}>{categoryLabel(r.category)}</Field>
                  {r.capacity && <Field label={ta.capacity}>{ta.capacities[r.capacity] ?? r.capacity}</Field>}
                  {r.ip && <Field label={ta.columns.ip}>{r.ip}</Field>}
                  {clientOfDetail(r.detail) && (
                    <Field label={tcl.request.fields.client}>
                      <span data-slot="audit-client">{clientOfDetail(r.detail)}</span>
                    </Field>
                  )}
                  <Field label={td.key}>
                    <code className="text-xs">{r.kind}</code>
                  </Field>
                </dl>
              </section>
              <section className="grid gap-2" aria-labelledby="audit-drawer-detail">
                <h3 id="audit-drawer-detail" className="text-sm font-medium">
                  {td.detail}
                </h3>
                {hasDetail ? (
                  <pre
                    data-slot="audit-drawer-json"
                    className="max-h-80 overflow-auto rounded-md bg-muted p-3 font-mono text-xs break-all whitespace-pre-wrap"
                  >
                    {JSON.stringify(r.detail, null, 2)}
                  </pre>
                ) : (
                  <p className="text-sm text-muted-foreground">{td.noDetail}</p>
                )}
              </section>
              <section className="grid gap-2" aria-labelledby="audit-drawer-ids">
                <h3 id="audit-drawer-ids" className="text-sm font-medium">
                  {td.ids}
                </h3>
                <div className="grid gap-2" data-slot="audit-drawer-ids">
                  <p className="text-xs text-muted-foreground">{td.eventId}</p>
                  <Copyable label={td.eventId} value={r.id} />
                  {r.actor && (
                    <>
                      <p className="text-xs text-muted-foreground">{td.actorId}</p>
                      <Copyable label={td.actorId} value={r.actor} />
                    </>
                  )}
                  {r.user && (
                    <>
                      <p className="text-xs text-muted-foreground">{td.targetId}</p>
                      <Copyable label={td.targetId} value={r.user} />
                    </>
                  )}
                </div>
              </section>
            </div>
            {(r.actor || r.user) && (
              <SheetFooter className="flex-row flex-wrap justify-end gap-2 border-t p-4">
                {r.actor && (
                  <Button
                    type="button"
                    variant="outline"
                    data-slot="audit-only-actor"
                    onClick={() => onOnly({ actor: r.actor! })}
                  >
                    {td.onlyActor}
                  </Button>
                )}
                {r.user && (
                  <Button
                    type="button"
                    variant="outline"
                    data-slot="audit-only-target"
                    onClick={() => onOnly({ user: r.user! })}
                  >
                    {td.onlyTarget}
                  </Button>
                )}
              </SheetFooter>
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
