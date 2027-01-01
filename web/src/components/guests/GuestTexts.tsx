// What guests typed that could not be written into a page (docs/api.md, "Editing without signing in"), for those who can
// edit it: the list, and of each one the text itself and the question before it is deleted, as steps of one dialog.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { ArrowLeft, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useAllowMoreGuests, useDeleteGuestText, usePageGuests } from '@/api/guests'
import { usePage } from '@/api/hooks'
import type { HeldGuestText, SpaceInfo } from '@/api/types'
import { ErrorState, Spinner } from '@/components/common'
import { withChangeWide } from '@/components/device/WithChange'
import { Ask } from '@/components/sharing/ShareDialog'
import { Button } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Arrive, Rows, Steps } from '@/components/ui/motion'
import { InnerStep, useInnerStep } from '@/components/ui/question'
import { t } from '@/i18n'
import { tgu } from '@/i18n/guests'
import { chunk } from '@/lib/chunk'
import { failureText } from '@/lib/failure'
import { useLayer } from '@/lib/layers'
import { ROW_LIST, ROW_TWO } from '@/lib/listRow'
import { absoluteTime, dayToCome } from '@/lib/time'
import { touchHit } from '@/lib/touch'
import { cn } from '@/lib/utils'

const ChangeText = chunk(() => import('@/components/device/ChangeText'))

// As in ChangeView: more letters than this take a phone many seconds to compare and draw.
const MOST = 400_000

const words = tgu.texts

export function GuestTextsDialog({
  space,
  page,
  open,
  onOpenChange,
}: {
  space: SpaceInfo
  page: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const back = useRef<(() => void) | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <Dialog
      open={open}
      busy={busy}
      onOpenChange={(next, details) => {
        if (next || details.reason !== 'escape-key' || !back.current) return onOpenChange(next)
        details.cancel()
        back.current()
      }}
    >
      <DialogContent sheet data-slot="guest-texts" className={cn('sm:max-w-lg', withChangeWide)}>
        <InnerStep value={back}>
          <Parts space={space} page={page} onBusy={setBusy} />
        </InnerStep>
      </DialogContent>
    </Dialog>
  )
}

// Mounted only while open (and while it closes): it starts on the list each time.
function Parts({ space, page, onBusy }: { space: SpaceInfo; page: string; onBusy: (busy: boolean) => void }) {
  const q = usePageGuests(space.id, page)
  const remove = useDeleteGuestText(space.id, page)
  const more = useAllowMoreGuests(space.id, page)
  const [looked, setLooked] = useState<HeldGuestText | null>(null)
  const [asked, setAsked] = useState<HeldGuestText | null>(null)
  const step = asked ? 'ask' : looked ? 'view' : 'list'
  const list = useRef<HTMLDivElement>(null)
  // What was pressed to leave a step: the keyboard goes back to it.
  const lookedFrom = useRef<HTMLElement | null>(null)
  const askedFrom = useRef<HTMLElement | null>(null)
  const focusNext = useRef<RefObject<HTMLElement | null> | null>(null)
  useLayoutEffect(() => {
    const to = focusNext.current
    if (!to) return
    focusNext.current = null
    // (Its row may be gone.)
    ;(to.current?.isConnected ? to.current : list.current)?.focus({ preventScroll: true })
  }, [step])
  const deleting = remove.isPending
  useEffect(() => onBusy(deleting), [deleting, onBusy])
  const closeLook = useCallback(() => {
    focusNext.current = lookedFrom
    setLooked(null)
  }, [])
  const closeAsk = useCallback(() => {
    if (deleting) return
    focusNext.current = askedFrom
    setAsked(null)
  }, [deleting])
  useLayer(looked !== null, closeLook)
  useLayer(asked !== null, closeAsk)
  useInnerStep(asked ? closeAsk : looked ? closeLook : null)

  const toList = () => {
    focusNext.current = list
    setAsked(null)
    setLooked(null)
  }
  const ask = (text: HeldGuestText, from: HTMLElement) => {
    askedFrom.current = from
    setAsked(text)
  }
  const confirm = ({ id, version }: HeldGuestText) =>
    remove.mutate(
      { id, version },
      {
        onSuccess: () => {
          toast.success(words.removed)
          toList()
        },
        onError: (e) => {
          // Its guest replaced it or took it back.
          if (e instanceof ApiError && e.status === 404) {
            toast.error(words.changed)
            return toList()
          }
          toast.error(words.removeFailed, { description: failureText(e) })
        },
      },
    )
  const paused = q.data?.paused
  return (
    <Steps step={step} depth={step === 'list' ? 0 : step === 'view' ? 1 : 2} className="flex min-w-0 flex-col gap-4">
      <div ref={list} tabIndex={-1} hidden={step !== 'list'} className="flex min-w-0 flex-col gap-4 outline-none">
        {step === 'list' && (
          <DialogHeader className="pr-9">
            <DialogTitle>{words.title}</DialogTitle>
            <DialogDescription>{words.about}</DialogDescription>
          </DialogHeader>
        )}
        <Arrive
          waiting={
            q.isPending && (
              <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <Spinner />
                {t.common.loading}
              </p>
            )
          }
        >
          {q.isError && !q.data && (
            <ErrorState error={q.error} message={words.loadFailed} onRetry={() => void q.refetch()} />
          )}
          {q.data && (
            <>
              {paused && (
                <div className="flex min-w-0 flex-col items-start gap-2">
                  <p className="text-sm break-words">{words.paused[paused]}</p>
                  {paused === 'size' && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      busy={more.isPending}
                      onClick={() =>
                        more.mutate(undefined, {
                          onSuccess: () => {
                            // The button goes with the pause.
                            list.current?.focus({ preventScroll: true })
                            toast.success(words.moreDone)
                          },
                          onError: (e) => toast.error(words.moreFailed, { description: failureText(e) }),
                        })
                      }
                    >
                      {words.more}
                    </Button>
                  )}
                </div>
              )}
              {q.data.held.length === 0 ? (
                <p className="text-sm text-muted-foreground">{words.none}</p>
              ) : (
                <Rows as="ul" className={ROW_LIST}>
                  {q.data.held.map((text) => {
                    const date = absoluteTime(text.at)
                    return (
                      <li key={text.id} className={cn('flex min-w-0 flex-wrap items-center gap-x-2 py-1.5', ROW_TWO)}>
                        <div className="min-w-0 flex-1 basis-40 break-words">
                          <p className="text-sm/5 font-medium">{words.at(date)}</p>
                          <p className="text-xs/4 text-muted-foreground">{words.why[text.why]}</p>
                          <p className="text-xs/4 text-muted-foreground">{words.until(dayToCome(text.until))}</p>
                        </div>
                        <div className="ml-auto flex shrink-0 items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className={touchHit}
                            aria-label={words.lookAt(date)}
                            onClick={(e) => {
                              lookedFrom.current = e.currentTarget
                              setLooked(text)
                            }}
                          >
                            {words.look}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className={cn('text-muted-foreground', touchHit)}
                            aria-label={words.removeAt(date)}
                            title={words.remove}
                            onClick={(e) => ask(text, e.currentTarget)}
                          >
                            <Trash2 aria-hidden="true" />
                          </Button>
                        </div>
                      </li>
                    )
                  })}
                </Rows>
              )}
            </>
          )}
        </Arrive>
      </div>
      {looked && (
        <div data-slot="change-view" hidden={!!asked} className="flex min-w-0 flex-col gap-4">
          <Look space={space.id} page={page} text={looked} shown={!asked} onBack={closeLook} onDelete={ask} />
        </div>
      )}
      {asked && (
        <Ask
          question={{ title: words.removeTitle, text: words.removeText, confirm: words.remove }}
          destructive
          busy={deleting}
          onBack={closeAsk}
          onConfirm={() => confirm(asked)}
        />
      )}
    </Steps>
  )
}

// One text: what the guest changed, or the text as it is where what they started from is not known any more.
function Look({
  space,
  page,
  text,
  shown,
  onBack,
  onDelete,
}: {
  space: string
  page: string
  text: HeldGuestText
  // The question before deleting stands in its place, and has the dialog's title then.
  shown: boolean
  onBack: () => void
  onDelete: (text: HeldGuestText, from: HTMLElement) => void
}) {
  // For the pictures of the text. A deleted page is not there to say it.
  const folder = usePage(space, page).data?.folder ?? ''
  const start = useRef<HTMLButtonElement>(null)
  useEffect(() => start.current?.focus({ preventScroll: true }), [])
  const [bar, setBar] = useState<HTMLElement | null>(null)
  const [older, newer] = useMemo(() => {
    const now = { meta: {}, body: text.body }
    return [text.base === undefined ? now : { meta: {}, body: text.base }, now]
  }, [text])
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const later = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(later)
  }, [copied])
  const copy = () =>
    void Promise.resolve()
      .then(() => navigator.clipboard.writeText(text.body))
      .then(
        () => setCopied(true),
        () => toast.error(t.code.copyFailed),
      )
  const long = (text.base?.length ?? 0) + text.body.length > MOST
  return (
    <>
      {shown && (
        <DialogHeader className="pr-9">
          <div className="flex min-w-0 items-center gap-1.5">
            <Button
              ref={start}
              type="button"
              variant="ghost"
              size="icon-sm"
              className={cn('-my-1.5 -ml-1.5 shrink-0 pointer-coarse:-my-2.5', touchHit)}
              onClick={onBack}
              aria-label={words.back}
              title={words.back}
            >
              <ArrowLeft />
            </Button>
            <DialogTitle className="min-w-0 break-words">{words.at(absoluteTime(text.at))}</DialogTitle>
          </div>
          <DialogDescription>
            {words.why[text.why]} · {words.until(dayToCome(text.until))}
          </DialogDescription>
        </DialogHeader>
      )}
      {long ? (
        <pre className="font-mono text-xs/5 [overflow-wrap:anywhere] whitespace-pre-wrap">{text.body}</pre>
      ) : (
        <div className="min-w-0">
          <ChangeText
            space={space}
            folder={folder}
            older={older}
            newer={newer}
            moved={false}
            onDevice={false}
            bar={bar}
            waiting={
              <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <Spinner />
                {t.common.loading}
              </p>
            }
          />
        </div>
      )}
      <DialogFooter className="flex items-center">
        <div ref={setBar} className="flex min-w-0 grow items-center gap-1" />
        <Button type="button" variant="outline" onClick={(e) => onDelete(text, e.currentTarget)}>
          <Trash2 aria-hidden="true" />
          {words.remove}
        </Button>
        <CopyButton copied={copied} words={words} onClick={copy} />
      </DialogFooter>
    </>
  )
}
