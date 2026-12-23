// The check page of a space: the files that have a problem, from the index, grouped by kind. The two kinds that can
// be mended in place have a button. The code is a chunk of its own, loaded when the page is opened.

import { LIST_COLUMN } from '@/components/layout/frames'
import { useState, useRef } from 'react'
import { Link, useSearchParams } from 'react-router'
import { CheckCircle2, History } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { errorMessage, useActiveSpace, useChecks, useFixCheck, useSpacePermissions, useUrls } from '@/api/hooks'
import { fileUrl } from '@/api/client'
import { formatBytes } from '@/lib/bytes'
import { linkOpening } from '@/lib/fileAddress'
import { daysSince } from '@/lib/time'
import type { Problem, ProblemKind } from '@/api/types'
import { ErrorState, Spinner } from '@/components/common'
import { isLost } from '@/lib/failure'
import { ListSkeleton } from '@/components/skeletons'
import { PageHeading } from '@/components/layout/PageHeading'
import { BarTitle } from '@/components/layout/BarTitle'
import { PAGE_ICONS } from '@/lib/pageIcons'
import { TopBar } from '@/components/layout/TopBar'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { CleanupDialog, RemovedDialog } from '@/components/checks/AttachmentCleanup'
import { Button } from '@/components/ui/button'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { ct } from '@/i18n/checks'
import { t } from '@/i18n'
import { CARD_EDGE, PILL, PILL_GROUP, TEXT_LINK } from '@/lib/density'
import { Rows } from '@/components/ui/motion'

// In the order the server lists them.
const KINDS: readonly ProblemKind[] = [
  'no_id',
  'duplicate_id',
  'bad_header',
  'type_mismatch',
  'not_in_type',
  'broken_link',
  'broken_anchor',
  'missing_asset',
  'duplicate_title',
  'unreferenced_attachment',
  'icon_invalid',
]
const PAGE = 50
const isKind = (v: unknown): v is ProblemKind => KINDS.some((k) => k === v)

const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const text = (v: unknown): string => (typeof v === 'string' ? v : '')
const lineOf = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)
const folderOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')

export default function CheckPage() {
  const heading = useRef<HTMLHeadingElement>(null)
  const urls = useUrls()
  const { id: space, spaces } = useActiveSpace()
  const { write, manage } = useSpacePermissions()
  const [params, setParams] = useSearchParams()
  const asked = params.get('kind')
  const kind: ProblemKind | '' = isKind(asked) ? asked : ''
  const checks = useChecks(kind)
  const fix = useFixCheck()
  // The problem whose fields are about to be removed, waiting for a yes.
  const [asking, setAsking] = useState<Problem | null>(null)
  // The two dialogs of the files no page refers to: the review that removes them, and the list that puts them back.
  const [reviewing, setReviewing] = useState(false)
  const [removed, setRemoved] = useState(false)
  useDocumentTitle(`${ct.pageTitle(spaces.find((s) => s.id === space)?.name ?? space ?? '')} · ${t.appName}`)

  const pick = (next: ProblemKind | '') => setParams(next ? { kind: next } : {}, { replace: true })

  const run = (p: Problem) => {
    if (!p.fix) return
    fix.mutate(
      { kind: p.fix === 'add_id' ? 'no_id' : 'not_in_type', path: p.path, baseRev: p.rev },
      {
        onSuccess: () => toast.success(p.fix === 'add_id' ? ct.fix.addIdDone(p.path) : ct.fix.removeFieldsDone(p.path)),
        onError: (e) => {
          const code = e instanceof ApiError ? (e.code as string) : ''
          toast.error(
            code === 'conflict'
              ? ct.fix.conflict
              : code === 'not_found'
                ? ct.fix.gone
                : code === 'not_fixable'
                  ? ct.fix.notFixable
                  : errorMessage(e, ct.fix.failed),
          )
        },
      },
    )
  }

  let body
  if (checks.isPending) body = <ListSkeleton />
  else if (checks.isError && (!checks.data || !isLost(checks.error)))
    body = (
      <ErrorState place="list" error={checks.error} message={ct.loadFailed} onRetry={() => void checks.refetch()} />
    )
  else {
    const counts = checks.data.pages[0].counts
    const items = checks.data.pages.flatMap((page) => page.items)
    const total = KINDS.reduce((n, k) => n + (counts[k] ?? 0), 0)
    const shown = kind ? (counts[kind] ?? 0) : total
    const fixable = (counts.no_id ?? 0) + (counts.not_in_type ?? 0)
    // The listing is by kind, so the runs of one kind are the groups.
    const groups: { kind: ProblemKind; items: Problem[] }[] = []
    for (const p of items) {
      const last = groups[groups.length - 1]
      if (last && last.kind === p.kind) last.items.push(p)
      else groups.push({ kind: p.kind, items: [p] })
    }
    const busy = fix.isPending
    // A row keeps its key while others above it are fixed: what it says, and which of the same it is.
    const seen = new Map<string, number>()
    const keyOf = (p: Problem) => {
      const said = JSON.stringify([p.kind, p.path, p.message, p.detail])
      const n = seen.get(said) ?? 0
      seen.set(said, n + 1)
      return `${said}:${n}`
    }
    const review =
      manage && (counts.unreferenced_attachment ?? 0) > 0 ? (
        <Button
          variant="outline"
          size="sm"

          data-review-attachments
          onClick={() => setReviewing(true)}
        >
          {ct.attachments.review}
        </Button>
      ) : null
    body =
      total === 0 ? (
        <div className="pb-fade flex flex-col items-center gap-2 py-16 text-center" data-testid="check-empty">
          <CheckCircle2 className="size-8 text-muted-foreground" />
          <p className="text-sm font-medium">{ct.empty}</p>
          <p className="text-xs text-muted-foreground">{ct.emptyHelp}</p>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{ct.intro}</p>
          <nav
            aria-label={ct.filterLabel}
            className={`flex flex-wrap gap-1.5 ${PILL_GROUP}`}
            data-testid="check-summary"
          >
            <Chip active={kind === ''} onClick={() => pick('')} label={ct.all} count={total} kind="all" />
            {KINDS.filter((k) => (counts[k] ?? 0) > 0 || k === kind).map((k) => (
              <Chip
                key={k}
                active={kind === k}
                onClick={() => pick(k)}
                label={ct.kinds[k].title}
                count={counts[k] ?? 0}
                kind={k}
              />
            ))}
          </nav>
          {!write && fixable > 0 && (
            <p className={`pb-fade rounded-lg border p-3 text-xs text-muted-foreground ${CARD_EDGE}`}>
              {ct.fix.readOnly}
            </p>
          )}
          {shown === 0 && kind !== '' && (
            <div className="pb-fade flex flex-col items-center gap-3 py-10 text-center">
              <p className="text-sm text-muted-foreground">{ct.emptyKind}</p>
              <Button variant="outline" size="sm" onClick={() => pick('')}>
                {ct.showAll}
              </Button>
            </div>
          )}
          <Rows as="div" className="space-y-5 empty:hidden">
            {groups.map((g) => (
              <Group
                key={g.kind}
                kind={g.kind}
                count={counts[g.kind] ?? g.items.length}
                action={g.kind === 'unreferenced_attachment' ? review : null}
              >
                {g.items.map((p) => (
                  <Row
                    key={keyOf(p)}
                    problem={p}
                    pageUrl={urls.page}
                    folderUrl={urls.folder}
                    canFix={write}
                    space={space ?? ''}
                    working={busy && fix.variables?.path === p.path}
                    disabled={busy}
                    onFix={(x) => (x.fix === 'remove_fields' ? setAsking(x) : run(x))}
                  />
                ))}
              </Group>
            ))}
          </Rows>
          {checks.hasNextPage && (
            <div className="flex flex-col items-center gap-2 pt-1">
              {checks.isFetchNextPageError && <p className="pb-fade text-xs text-destructive">{ct.moreFailed}</p>}
              <Button
                variant="outline"
                disabled={checks.isFetchingNextPage}
                onClick={() => void checks.fetchNextPage()}
              >
                {checks.isFetchingNextPage ? (
                  <>
                    <Spinner />
                    {ct.moreLoading}
                  </>
                ) : checks.isFetchNextPageError ? (
                  ct.retry
                ) : (
                  ct.more(Math.max(1, Math.min(PAGE, shown - items.length)))
                )}
              </Button>
            </div>
          )}
        </>
      )
  }

  const fields = asking ? texts(asking.detail?.fields).join(', ') : ''
  const summary =
    checks.data &&
    ct.summary(
      KINDS.reduce((n, k) => (k === 'unreferenced_attachment' ? n : n + (checks.data.pages[0].counts[k] ?? 0)), 0),
    )
  return (
    <>
      <TopBar>
        <BarTitle icon={PAGE_ICONS.check} of={heading}>
          {ct.title}
        </BarTitle>
        {checks.data && <span className="pb-fade shrink-0 text-xs text-muted-foreground max-md:hidden">{summary}</span>}
      </TopBar>
      <div className={`${LIST_COLUMN} space-y-5`}>
        <PageHeading ref={heading} counted note={summary}>
          {ct.title}
        </PageHeading>
        {manage && (
          <div className="flex justify-end">
            <Button
              variant="ghost"
              size="sm"

              data-removed-attachments
              onClick={() => setRemoved(true)}
            >
              <History />
              {ct.attachments.removedButton}
            </Button>
          </div>
        )}
        {body}
      </div>
      {manage && (
        <>
          <CleanupDialog open={reviewing} onOpenChange={setReviewing} />
          <RemovedDialog open={removed} onOpenChange={setRemoved} />
        </>
      )}
      <AlertDialog open={asking !== null} onOpenChange={(open) => !open && setAsking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{ct.fix.confirmTitle}</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {asking ? ct.fix.confirmHelp(asking.path, fields) : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{ct.fix.cancel}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (asking) run(asking)
                setAsking(null)
              }}
            >
              {ct.fix.confirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function Chip({
  active,
  onClick,
  label,
  count,
  kind,
}: {
  active: boolean
  onClick: () => void
  label: string
  count: number
  kind: string
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      data-chip={kind}
      onClick={onClick}
      className={`${PILL} inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 ${active ? 'border-brand bg-brand/10 font-medium' : 'hover:bg-muted/50'}`}
    >
      <span className="truncate">{label}</span>
      <span className="tabular-nums text-muted-foreground">{count}</span>
    </button>
  )
}

function Group({
  kind,
  count,
  action,
  children,
}: {
  kind: ProblemKind
  count: number
  action?: React.ReactNode
  children: React.ReactNode
}) {
  const id = `check-${kind}`
  return (
    <section aria-labelledby={id} data-kind={kind} className="grid gap-2">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="grid min-w-0 flex-1 basis-60 gap-0.5">
          <h2 id={id} className="flex items-baseline gap-2 text-sm font-semibold">
            <span>{ct.kinds[kind].title}</span>
            <span className="text-xs font-normal tabular-nums text-muted-foreground">{count}</span>
          </h2>
          <p className="text-xs text-muted-foreground">{ct.kinds[kind].help}</p>
        </div>
        {action}
      </div>
      <Rows className="divide-y divide-border/60 rounded-lg border">{children}</Rows>
    </section>
  )
}

const linkClass = 'break-all underline-offset-2 hover:underline focus-visible:underline'

function Row({
  problem: p,
  pageUrl,
  folderUrl,
  canFix,
  space,
  working,
  disabled,
  onFix,
}: {
  problem: Problem
  pageUrl: (id: string) => string
  folderUrl: (path: string) => string
  canFix: boolean
  space: string
  working: boolean
  disabled: boolean
  onFix: (p: Problem) => void
}) {
  // A file that is a page opens in the editor; one that is not (no id, a header that cannot be read, an id another
  // file has) can only be shown in its folder.
  const isPage = !!p.id && p.kind !== 'duplicate_id'
  const to = isPage ? pageUrl(p.id!) : folderUrl(folderOf(p.path))
  const d = p.detail ?? {}
  return (
    <li data-problem={p.kind} data-path={p.path} className={`grid min-w-0 gap-1.5 px-3 py-2.5 ${CARD_EDGE}`}>
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
        {p.kind === 'unreferenced_attachment' ? (
          // A file, not a page or a folder of pages: it opens as the file, to be looked at before it goes.
          <a
            href={fileUrl(space, p.path)}
            {...linkOpening(fileUrl(space, p.path))}
            rel="noreferrer"
            className={`min-w-0 text-sm font-medium ${TEXT_LINK} ${linkClass}`}
          >
            {p.path}
          </a>
        ) : (
          <Link
            to={to}
            title={isPage ? ct.openPage : ct.openFolder}
            className={`min-w-0 text-sm font-medium ${TEXT_LINK} ${linkClass}`}
          >
            {p.path}
          </Link>
        )}
        {canFix && p.fix && (
          <Button variant="outline" size="sm" disabled={disabled} data-fix={p.fix} onClick={() => onFix(p)}>
            {working && <Spinner />}
            {working ? ct.fix.working : p.fix === 'add_id' ? ct.fix.addId : ct.fix.removeFields}
          </Button>
        )}
      </div>
      <Detail problem={p} detail={d} pageUrl={pageUrl} folderUrl={folderUrl} />
    </li>
  )
}

function Detail({
  problem: p,
  detail: d,
  pageUrl,
  folderUrl,
}: {
  problem: Problem
  detail: Record<string, unknown>
  pageUrl: (id: string) => string
  folderUrl: (path: string) => string
}) {
  const muted = 'text-xs text-muted-foreground'
  const code = 'rounded bg-muted px-1.5 py-0.5 font-mono text-xs break-all'
  switch (p.kind) {
    case 'no_id':
    case 'icon_invalid':
      return null
    case 'bad_header': {
      const line = lineOf(d.line)
      return (
        <div className="grid gap-1">
          {line > 0 && <p className={muted}>{ct.line(line)}</p>}
          {p.message && (
            <p className={muted}>
              {ct.header}: <span className="font-mono break-words">{p.message}</span>
            </p>
          )}
        </div>
      )
    }
    case 'type_mismatch':
    case 'not_in_type': {
      const fields = texts(d.fields)
      return (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className={muted}>{ct.fields}</span>
          {fields.length > 0 ? (
            fields.map((f) => (
              <code key={f} className={code}>
                {f}
              </code>
            ))
          ) : (
            <span className={muted}>{p.message}</span>
          )}
        </div>
      )
    }
    case 'broken_link': {
      const line = lineOf(d.line)
      const target = text(d.target)
      return (
        <p className={`${muted} break-words`}>
          {ct.target} <code className={code}>{target || p.message}</code>
          {line > 0 && <> · {ct.line(line)}</>}
        </p>
      )
    }
    case 'unreferenced_attachment': {
      const days = typeof d.since === 'string' ? daysSince(d.since) : 0
      const bytes = typeof d.bytes === 'number' ? d.bytes : 0
      return (
        <p className={muted}>
          {formatBytes(bytes)} · {ct.attachments.age(days)}
        </p>
      )
    }
    case 'broken_anchor':
    case 'missing_asset': {
      const target = text(d.target)
      return (
        <p className={`${muted} break-words`}>
          {ct.target} <code className={code}>{target || p.message}</code>
        </p>
      )
    }
    case 'duplicate_id':
    case 'duplicate_title': {
      const paths = texts(d.paths)
      return (
        <div className="grid gap-1">
          {p.kind === 'duplicate_id' && p.id && (
            <p className={muted}>
              <Link to={pageUrl(p.id)} className={linkClass}>
                {ct.sharedId(p.id)}
              </Link>
            </p>
          )}
          {paths.length > 0 && (
            <>
              <p className={muted}>{ct.files}</p>
              <ul className="grid gap-0.5">
                {paths.map((x) => (
                  <li key={x} className="min-w-0 text-xs">
                    <Link to={folderUrl(folderOf(x))} title={ct.openFolder} className={linkClass}>
                      {x}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )
    }
  }
}
