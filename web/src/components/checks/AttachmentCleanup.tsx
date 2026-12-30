// The removal of attachments no page refers to, by hand: a dialog that lists them to be ticked, a preview (the server's
// dry run), a second confirmation, and what came of it; and a dialog of what was removed in the last 30 days, to be put
// back. Nothing here removes anything on its own, and everything the server keeps or refuses is shown with its reason.

import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import {
  errorMessage,
  useChecks,
  useCleanupAttachments,
  useRemovedAttachments,
  useRestoreAttachments,
  useSpaceStorage,
} from '@/api/hooks'
import type { CleanupAttachmentsResult, Problem } from '@/api/types'
import { ErrorState } from '@/components/common'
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
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { keptInHistory } from '@/lib/attachmentPlace'
import { formatBytes } from '@/lib/bytes'
import { daysSince, relativeTime } from '@/lib/time'
import { ct } from '@/i18n/checks'
import { Checkbox } from '@/components/ui/checkbox'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { CARD_EDGE } from '@/lib/density'
import { Arrive, Rows, Swap } from '@/components/ui/motion'

const KIND = 'unreferenced_attachment'

interface Candidate {
  path: string
  bytes: number
  days: number
}

const candidateOf = (p: Problem): Candidate => {
  const d = p.detail ?? {}
  return {
    path: p.path,
    bytes: typeof d.bytes === 'number' ? d.bytes : 0,
    days: typeof d.since === 'string' ? daysSince(d.since) : 0,
  }
}

const rowClass = `${CHECK_LABEL} min-h-11 min-w-0 gap-x-3 px-3 py-2 text-sm hover:bg-muted/40`

type Phase = 'pick' | 'preview' | 'result'

// Each time it is opened it starts from the beginning: nothing is chosen, nothing previewed, and the list is read anew.
export function CleanupDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return open ? <CleanupSession onOpenChange={onOpenChange} /> : null
}

function CleanupSession({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const checks = useChecks(KIND)
  const cleanup = useCleanupAttachments()
  const inHistory = keptInHistory(useSpaceStorage()?.assets)
  const [phase, setPhase] = useState<Phase>('pick')
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [preview, setPreview] = useState<CleanupAttachmentsResult | null>(null)
  const [result, setResult] = useState<CleanupAttachmentsResult | null>(null)
  const [error, setError] = useState('')
  const [asking, setAsking] = useState(false)

  // The list has all of the files the server lists (50 a request), read as long as the dialog is open.
  const { hasNextPage, isFetchingNextPage, fetchNextPage, isFetchNextPageError } = checks
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage()
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage])

  const items = useMemo(
    () => (checks.data?.pages.flatMap((p) => p.items) ?? []).filter((p) => p.kind === KIND).map(candidateOf),
    [checks.data],
  )
  // A file that is gone from the list (removed, or referred to by now) cannot stay chosen.
  const present = useMemo(() => new Set(items.map((i) => i.path)), [items])
  const picked = items.filter((i) => chosen.has(i.path) && present.has(i.path))
  const pickedBytes = picked.reduce((n, i) => n + i.bytes, 0)
  const sizes = useMemo(() => new Map(items.map((i) => [i.path, i.bytes])), [items])

  const toggle = (path: string) =>
    setChosen((was) => {
      const next = new Set(was)
      if (!next.delete(path)) next.add(path)
      return next
    })

  const runPreview = () => {
    setError('')
    cleanup.mutate(
      { paths: picked.map((i) => i.path), dryRun: true },
      {
        onSuccess: (r) => {
          setPreview(r)
          setPhase('preview')
        },
        onError: (e) => setError(errorMessage(e, ct.attachments.dialog.previewFailed)),
      },
    )
  }

  const runRemove = () => {
    if (!preview) return
    setError('')
    cleanup.mutate(
      { paths: preview.removed.map((r) => r.path) },
      {
        onSuccess: (r) => {
          setResult(r)
          setPhase('result')
          if (r.removed.length > 0)
            toast.success(ct.attachments.result.removed(r.removed.length, formatBytes(sum(r.removed))))
        },
        onError: (e) => {
          setPhase('pick')
          setError(errorMessage(e, ct.attachments.dialog.removeFailed))
        },
      },
    )
  }

  const busy = cleanup.isPending
  const wasPreview = phase === 'preview' && preview
  return (
    <>
      <Dialog open busy={busy} onOpenChange={(next) => !busy && onOpenChange(next)}>
        <DialogContent sheet className="sm:max-w-xl" data-testid="cleanup-dialog">
          <DialogHeader>
            <DialogTitle>{ct.attachments.dialog.title}</DialogTitle>
            <DialogDescription>{ct.attachments.dialog.help}</DialogDescription>
          </DialogHeader>

          <Swap on={phase} className="grid min-w-0 gap-4">
            {phase === 'pick' && (
              <>
                <Arrive
                  waiting={
                    checks.isPending && (
                      <p className="py-6 text-center text-sm text-muted-foreground">{ct.attachments.dialog.loading}</p>
                    )
                  }
                >
                  {checks.isError ? (
                    <ErrorState
                      error={checks.error}
                      message={ct.attachments.dialog.loadFailed}
                      onRetry={() => void checks.refetch()}
                    />
                  ) : items.length === 0 ? (
                    <p className="pb-fade py-6 text-center text-sm text-muted-foreground" data-testid="cleanup-none">
                      {ct.attachments.dialog.none}
                    </p>
                  ) : (
                    <>
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <p className="text-xs text-muted-foreground" aria-live="polite" data-testid="cleanup-selected">
                          {ct.attachments.dialog.selected(picked.length, formatBytes(pickedBytes))}
                        </p>
                        <Button
                          variant="ghost"
                          size="sm"

                          onClick={() =>
                            setChosen(picked.length === items.length ? new Set() : new Set(items.map((i) => i.path)))
                          }
                        >
                          {picked.length === items.length
                            ? ct.attachments.dialog.selectNone
                            : ct.attachments.dialog.selectAll}
                        </Button>
                      </div>
                      <Rows
                        aria-label={ct.attachments.dialog.listLabel}
                        className="max-h-[50dvh] divide-y divide-border/60 overflow-y-auto overscroll-contain rounded-lg border"
                      >
                        {items.map((i) => (
                          <li key={i.path} data-attachment={i.path}>
                            <label className={rowClass}>
                              <Checkbox
                                className={CHECK_LINE}
                                checked={chosen.has(i.path)}
                                onChange={() => toggle(i.path)}
                              />
                              <span className="grid min-w-0 flex-1 gap-0.5">
                                <span className="min-w-0 break-all font-medium">{i.path}</span>
                                <span className="text-xs text-muted-foreground">
                                  {formatBytes(i.bytes)} · {ct.attachments.age(i.days)}
                                </span>
                              </span>
                            </label>
                          </li>
                        ))}
                      </Rows>
                      {(checks.data?.pages.at(-1)?.counts[KIND] ?? 0) > items.length && (
                        <p className="text-xs text-muted-foreground">{ct.attachments.dialog.moreOther}</p>
                      )}
                      {isFetchNextPageError && <p className="pb-fade text-xs text-destructive">{ct.moreFailed}</p>}
                    </>
                  )}
                </Arrive>
                {error && (
                  <p className="pb-fade text-xs text-destructive" role="alert">
                    {error}
                  </p>
                )}
              </>
            )}

            {wasPreview && (
              <div className="grid min-w-0 gap-3" data-testid="cleanup-preview">
                <p className="text-sm font-medium" aria-live="polite">
                  {preview.removed.length > 0
                    ? ct.attachments.dialog.willRemove(preview.removed.length, formatBytes(sum(preview.removed)))
                    : ct.attachments.dialog.nothingToRemove}
                </p>
                {preview.removed.length > 0 && (
                  <ul className="max-h-[30dvh] divide-y divide-border/60 overflow-y-auto overscroll-contain rounded-lg border">
                    {preview.removed.map((r) => (
                      <li
                        key={r.path}
                        className={`grid min-w-0 gap-0.5 px-3 py-2 text-sm ${CARD_EDGE}`}
                        data-will-remove={r.path}
                      >
                        <span className="min-w-0 break-all">{r.path}</span>
                        <span className="text-xs text-muted-foreground">
                          {formatBytes(r.bytes || (sizes.get(r.path) ?? 0))}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <Kept kept={preview.kept} intro={ct.attachments.dialog.willKeep(preview.kept.length)} />
                {error && (
                  <p className="pb-fade text-xs text-destructive" role="alert">
                    {error}
                  </p>
                )}
              </div>
            )}

            {phase === 'result' && result && (
              <div className="grid min-w-0 gap-3" data-testid="cleanup-result">
                <p className="text-sm font-medium" aria-live="polite">
                  {result.removed.length > 0
                    ? ct.attachments.result.removed(result.removed.length, formatBytes(sum(result.removed)))
                    : ct.attachments.result.nothing}
                </p>
                <Kept kept={result.kept} intro={ct.attachments.result.kept(result.kept.length)} />
              </div>
            )}
          </Swap>

          <DialogFooter>
            {phase === 'pick' && (
              <>
                <Button variant="outline" onClick={() => onOpenChange(false)}>
                  {ct.attachments.dialog.close}
                </Button>
                <Button
                  busy={busy && ct.attachments.dialog.previewing}
                  disabled={picked.length === 0}
                  onClick={runPreview}
                >
                  {ct.attachments.dialog.preview}
                </Button>
              </>
            )}
            {wasPreview && (
              <>
                <Button variant="outline" disabled={busy} onClick={() => setPhase('pick')}>
                  {ct.attachments.dialog.back}
                </Button>
                <Button
                  variant="destructive"
                  busy={busy && ct.attachments.dialog.removing}
                  disabled={preview.removed.length === 0}
                  onClick={() => setAsking(true)}
                >
                  {ct.attachments.dialog.remove(preview.removed.length)}
                </Button>
              </>
            )}
            {phase === 'result' && <Button onClick={() => onOpenChange(false)}>{ct.attachments.dialog.done}</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{ct.attachments.confirm.title}</AlertDialogTitle>
            <AlertDialogDescription>
              {preview
                ? ct.attachments.confirm[inHistory ? 'help' : 'helpGone'](
                    preview.removed.length,
                    formatBytes(sum(preview.removed)),
                  )
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{ct.attachments.confirm.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setAsking(false)
                runRemove()
              }}
            >
              {ct.attachments.confirm.confirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

const sum = (fs: { bytes: number }[]) => fs.reduce((n, f) => n + f.bytes, 0)

// The files that were kept, each with why.
function Kept({ kept, intro }: { kept: CleanupAttachmentsResult['kept']; intro: string }) {
  if (kept.length === 0) return null
  return (
    <div className="grid min-w-0 gap-1.5" data-testid="cleanup-kept">
      <p className="text-xs font-medium text-muted-foreground">{intro}</p>
      <Rows className="max-h-[22dvh] divide-y divide-border/60 overflow-y-auto overscroll-contain rounded-lg border">
        {kept.map((k) => (
          <li
            key={k.path}
            className={`grid min-w-0 gap-0.5 px-3 py-2 text-sm ${CARD_EDGE}`}
            data-kept={k.path}
            data-reason={k.reason}
          >
            <span className="min-w-0 break-all">{k.path}</span>
            <span className="text-xs text-muted-foreground">{ct.attachments.reasons[k.reason]}</span>
          </li>
        ))}
      </Rows>
    </div>
  )
}

export function RemovedDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return open ? <RemovedSession onOpenChange={onOpenChange} /> : null
}

function RemovedSession({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const removed = useRemovedAttachments(true)
  const restore = useRestoreAttachments()
  const inHistory = keptInHistory(useSpaceStorage()?.assets)
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState('')

  const items = removed.data ?? []
  const present = new Set(items.map((i) => i.path))
  const picked = items.filter((i) => chosen.has(i.path) && present.has(i.path))
  const toggle = (path: string) =>
    setChosen((was) => {
      const next = new Set(was)
      if (!next.delete(path)) next.add(path)
      return next
    })

  const run = () => {
    setError('')
    restore.mutate(
      picked.map((i) => i.path),
      {
        onSuccess: (r) => {
          setChosen(new Set())
          toast.success(ct.attachments.removed.restored(r.restored.length))
        },
        onError: (e) => {
          const code = e instanceof ApiError ? (e.code as string) : ''
          setChosen(new Set())
          setError(
            code === 'exists'
              ? ct.attachments.removed.exists
              : code === 'not_found'
                ? ct.attachments.removed.gone
                : errorMessage(e, ct.attachments.removed.failed),
          )
        },
      },
    )
  }

  return (
    <Dialog open busy={restore.isPending} onOpenChange={(next) => !restore.isPending && onOpenChange(next)}>
      <DialogContent sheet className="sm:max-w-xl" data-testid="removed-dialog">
        <DialogHeader>
          <DialogTitle>{ct.attachments.removed.title}</DialogTitle>
          <DialogDescription>{ct.attachments.removed[inHistory ? 'help' : 'helpGone']}</DialogDescription>
        </DialogHeader>
        <Arrive
          waiting={
            removed.isPending && (
              <p className="py-6 text-center text-sm text-muted-foreground">{ct.attachments.removed.loading}</p>
            )
          }
        >
          {removed.isError ? (
            <ErrorState
              error={removed.error}
              message={ct.attachments.removed.loadFailed}
              onRetry={() => void removed.refetch()}
            />
          ) : items.length === 0 ? (
            <p className="pb-fade py-6 text-center text-sm text-muted-foreground" data-testid="removed-empty">
              {ct.attachments.removed.empty}
            </p>
          ) : (
            <Rows
              aria-label={ct.attachments.removed.listLabel}
              className="max-h-[50dvh] divide-y divide-border/60 overflow-y-auto overscroll-contain rounded-lg border"
            >
              {items.map((i) => (
                <li key={i.path} data-removed={i.path}>
                  <label className={rowClass}>
                    <Checkbox className={CHECK_LINE} checked={chosen.has(i.path)} onChange={() => toggle(i.path)} />
                    <span className="grid min-w-0 flex-1 gap-0.5">
                      <span className="min-w-0 break-all font-medium">{i.path}</span>
                      <span className="text-xs text-muted-foreground">
                        {formatBytes(i.bytes)} · {ct.attachments.removed.by(i.removedBy, relativeTime(i.removedAt))}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </Rows>
          )}
        </Arrive>
        {error && (
          <p className="pb-fade text-xs text-destructive" role="alert">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {ct.attachments.dialog.close}
          </Button>
          <Button
            busy={restore.isPending && ct.attachments.removed.restoring}
            disabled={picked.length === 0}
            onClick={run}
          >
            {picked.length === 0 ? ct.attachments.removed.restoreNone : ct.attachments.removed.restore(picked.length)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
