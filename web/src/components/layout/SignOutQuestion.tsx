import { Fragment, useEffect, useId, useRef, useState, useSyncExternalStore, type ComponentProps } from 'react'
import { X } from 'lucide-react'
import { onNextPerson, onSignedOut } from '@/api/client'
import { connection } from '@/api/exchange'
import { Spinner } from '@/components/common'
import {
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Disclosure } from '@/components/ui/disclosure'
import { CornerRoom } from '@/components/ui/layerHead'
import { ListEnd, useLongList } from '@/components/ui/long-list'
import { Reveal, Swap } from '@/components/ui/motion'
import { QuestionFrame, takeTurn } from '@/components/ui/question'
import { scrollFadeUpDownClass, useScrollFadeDown } from '@/components/ui/scroll-fade'
import type { UnsentText } from '@/editor/unsentOf'
import { t } from '@/i18n'
import { apiErrorText } from '@/i18n/apiErrors'
import { tk } from '@/i18n/kept'
import { tsi } from '@/i18n/sharedIn'
import { ttd } from '@/i18n/todos'
import { touchHit } from '@/lib/touch'
import { cn } from '@/lib/utils'
import { BESIDE, NAMED, signOutAsk, UNCHECKED, WHOLE, type Asks, type Shown } from './signOutAsk'

// The question before somebody signs out with texts on this device that the server does not have: send them first, keep
// them here, or delete them. Closing it means that they do not sign out. It names three first, so with a hundred it is as
// small as with four, and changes of kept spaces only when asked: then every one, since an answer may delete them all. The
// spaces that go as a whole, and those that could not be looked at, are all named at once. Long lists scroll by themselves. What each answer does is decided in useSignOut.
// The same question asks, of an app that could not sign out, whether to delete what is on this device and sign out; and where
// a newer version of the app made that, whether to leave it here and sign out.
export function SignOutQuestion() {
  const shown = useSyncExternalStore(signOutAsk.subscribe, signOutAsk.shown)
  useEffect(() => signOutAsk.host(), [])
  const wanted = shown?.open ?? false
  // Another question may be on the screen.
  const [turn, setTurn] = useState(false)
  useEffect(() => {
    if (!wanted) return
    const leave = takeTurn(() => setTurn(true))
    // The session has ended by itself, or is somebody else's: there is nothing left to ask, and nothing is deleted.
    const off = [onSignedOut(signOutAsk.close), onNextPerson(signOutAsk.close)]
    return () => {
      setTurn(false)
      leave()
      off.forEach((fn) => fn())
    }
  }, [wanted])
  if (!shown) return null
  return <Asked shown={shown} open={wanted && turn} />
}

function nameOf(x: UnsentText): string {
  const words = t.unsent.signOut
  const name = x.name || t.editor.untitled
  if (x.kind === 'todo') return ttd.unsent(name)
  if (x.kind === 'share') return tsi.inQuestion(x.name || tsi.unnamed)
  return x.kind === 'note' ? words.note(name) : x.kind === 'template' ? words.template(name) : name
}

// Why sending is not offered, if it is not.
function noSending({ held, texts, keeps }: Asks, away: boolean): string {
  const words = t.unsent.signOut
  if (held) return words.held
  if (texts.every((x) => x.id.startsWith(BESIDE))) return tk.signOut.cannotSend
  if (texts.every((x) => x.goes === 'stays')) return words.allStay(texts.length)
  if (away) return words.away
  const stay = texts.filter((x) => x.goes === 'stays').length
  return !keeps && stay > 0 ? words.someCannot(stay) : ''
}

// A box that scrolls by itself, so that the title and the answers stay on the screen. `stop`: the keyboard stops at it, as
// there is more in it than fits. `two`: it is one of two.
function Scrolling({ stop, two, ...props }: { stop: boolean; two: boolean } & ComponentProps<'div'>) {
  const own = useRef<HTMLDivElement>(null)
  useScrollFadeDown(own)
  // (The ring is outside of the box, whose edges fade.)
  return (
    <div className="w-full rounded-sm keys:has-[>:focus-visible]:ring-2 keys:has-[>:focus-visible]:ring-ring/50">
      <div
        ref={own}
        role="group"
        tabIndex={stop ? 0 : undefined}
        className={cn(
          'overscroll-contain text-sm outline-none',
          two ? 'max-h-[min(14rem,25dvh)]' : 'max-h-[min(14rem,35dvh)]',
          scrollFadeUpDownClass,
        )}
        {...props}
      />
    </div>
  )
}

// So many rows are drawn at a time.
const STEP = 500

// The texts, those of `first` before the others. `folded`: the others only when they are asked for.
function Texts({
  first,
  others,
  label,
  folded,
  two,
  left,
  onAll,
}: {
  first: UnsentText[]
  others: UnsentText[]
  label: string
  folded: boolean
  // Another list may be open under it.
  two: boolean
  left: Asks['left']
  onAll?: () => void
}) {
  const words = t.unsent.signOut
  const [asked, setAsked] = useState(false)
  const open = asked || !folded
  const more = useLongList(others, nameOf, { first: STEP, from: Infinity })
  const id = useId()
  useEffect(() => {
    if (open) onAll?.()
  }, [open, onAll])
  const gap = left ? 'gap-2' : 'gap-1'
  const row = (x: UnsentText) => (
    <li key={x.id} className="min-w-0">
      {/* (Of all of a space the end says why it goes.) */}
      <p
        className={cn(
          '[overflow-wrap:anywhere]',
          !x.id.startsWith(WHOLE) && 'line-clamp-2',
          !left && 'text-muted-foreground',
        )}
        title={nameOf(x)}
      >
        {nameOf(x)}
      </p>
      {left && (
        <p className="text-xs text-muted-foreground">
          {words.why[x.goes === 'stays' ? 'stays' : (left.get(x.id) ?? 'now')]}
        </p>
      )}
    </li>
  )
  return (
    <div className="grid w-full min-w-0 justify-items-start gap-1">
      <Scrolling
        id={id}
        two={two}
        aria-label={label}
        stop={first.length > NAMED || (open && others.length > 0)}
        data-slot="sign-out-texts"
      >
        <ul className={cn('grid', gap)}>{first.map(row)}</ul>
        <Reveal open={open && others.length > 0} edge>
          <ul className={cn('grid', gap, left ? 'pt-2' : 'pt-1')}>{more.shown.map(row)}</ul>
          <ListEnd
            none={false}
            next={more.next}
            onMore={() => {
              // The button goes with the last step.
              if (others.length - more.shown.length <= STEP) document.getElementById(id)?.focus()
              more.showMore()
            }}
          />
        </Reveal>
      </Scrolling>
      {folded && others.length > 0 && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={cn('-ml-2.5', touchHit)}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setAsked(!asked)}
        >
          {open ? words.fewer : words.all(first.length + others.length)}
        </Button>
      )}
    </div>
  )
}

function Asked({ shown: { asks, phase }, open }: { shown: Shown; open: boolean }) {
  const words = t.unsent.signOut
  const away = useSyncExternalStore(connection.subscribe, () => connection.state() === 'away')
  const { left, keeps, held, exports, changed = false, newer } = asks
  // Nothing can be shown: there is one question alone.
  const last = asks.broken ? tk.signOut.broken : newer ? tk.signOut.newer : null
  const unchecked = asks.texts.filter((x) => x.id.startsWith(UNCHECKED))
  const texts = asks.texts.filter((x) => !x.id.startsWith(UNCHECKED))
  const n = texts.length
  // Nothing is known of but them.
  const blind = !last && n === 0
  // Changes of kept spaces are among them.
  const ofDevice = asks.texts.some((x) => x.kind === 'device')
  const asking = phase.is === 'asking'
  const others = texts.some((x) => x.kind !== 'device')
  // All of a space is more than any change. Then the ones that failed, which are the news.
  const whole = texts.filter((x) => x.id.startsWith(WHOLE))
  const single = texts.filter((x) => !x.id.startsWith(WHOLE))
  if (left) single.sort((a, b) => Number(b.goes === 'send') - Number(a.goes === 'send'))
  const named = [...whole, ...single.slice(0, NAMED)]
  const title = last
    ? last.title
    : blind
      ? tk.signOut.unchecked.title
      : left
        ? words.leftTitle(n)
        : (ofDevice ? tk.signOut : words).title(n)
  const stay = texts.filter((x) => x.goes === 'stays').length
  const why = last || blind ? '' : noSending({ ...asks, texts }, away)
  const maySend = !last && !held && !away && stay < n
  const note = why || (stay > 0 ? words.someStay(stay, !!left) : '')

  const send = useRef<HTMLButtonElement>(null)
  const keep = useRef<HTMLButtonElement>(null)
  const stop = useRef<HTMLButtonElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  // Never the one that deletes.
  const first = () => [send, keep, stop, close].map((r) => r.current).find((b) => b && !b.disabled) ?? null
  // What had the focus went with what was there before, or cannot be pressed any more. Or nothing here had it yet: an
  // answer within the first frame comes before the frame's own focus, which is then for a button that has gone.
  const state = `${phase.is} ${maySend}`
  const was = useRef(state)
  useEffect(() => {
    if (was.current === state) return
    was.current = state
    const at = document.activeElement
    const here = at?.closest('[data-slot="sign-out-question"]')
    if (open && (!here || (at as HTMLButtonElement).disabled)) first()?.focus()
  }, [state, open])

  const list = (
    <Swap on={`${!!left} ${named.map((x) => x.id).join('\n')}`}>
      <Texts
        key={`${!!left}`}
        first={named}
        others={single.slice(NAMED)}
        label={title}
        // (Under "View changes" they have been asked for.)
        folded={!ofDevice || !!left}
        two={unchecked.length > 0}
        left={left}
        onAll={asks.name}
      />
    </Swap>
  )
  const spaces = (
    <Scrolling
      stop={unchecked.length > NAMED}
      two={!blind}
      aria-label={blind ? title : tk.signOut.unchecked.more(unchecked.length)}
      data-slot="sign-out-unchecked"
    >
      <ul className="grid gap-1 text-muted-foreground">
        {unchecked.map((x) => (
          <li key={x.id} className="min-w-0 [overflow-wrap:anywhere]">
            {x.name || t.editor.untitled}
          </li>
        ))}
      </ul>
    </Scrolling>
  )

  const stopping = phase.is !== 'asking' && !!phase.stopping
  const decline = () => (asking ? signOutAsk.answer(null) : phase.stop?.())
  return (
    <QuestionFrame
      open={open}
      onDecline={() => {
        decline()
        if (asking) signOutAsk.close()
      }}
      onGone={() => !signOutAsk.shown()?.open && signOutAsk.gone()}
      busy={phase.is === 'leaving' && !phase.stop}
      sheet
      data-slot="sign-out-question"
      className="data-[size=default]:sm:max-w-md"
      initialFocus={first}
    >
      <AlertDialogHeader className="pr-9">
        <AlertDialogTitle className="text-balance [overflow-wrap:anywhere]">
          <Swap on={`${last?.title} ${!!left} ${n}`}>{title}</Swap>
        </AlertDialogTitle>
        <AlertDialogDescription>
          <Swap on={`${last?.title} ${blind} ${!!left}`}>
            {last
              ? newer
                ? [apiErrorText('newer', {}), newer === 'leaves' && tk.signOut.newer.stays]
                    .filter(Boolean)
                    .join(tk.signOut.newer.between)
                : tk.signOut.broken.help
              : blind
                ? tk.signOut.unchecked.help
                : left
                  ? words.leftHelp
                  : ofDevice
                    ? tk.signOut.help
                    : words.help(n)}
          </Swap>
        </AlertDialogDescription>
      </AlertDialogHeader>
      {changed && !last && (
        <p className="text-sm text-pretty" data-slot="sign-out-changed">
          {tk.signOut.changed}
        </p>
      )}
      {last ? null : blind ? (
        spaces
      ) : ofDevice && !left ? (
        <Disclosure
          label={tk.signOut.view}
          className="grid justify-items-start gap-2"
          buttonClassName="text-sm text-muted-foreground"
        >
          {list}
        </Disclosure>
      ) : (
        list
      )}
      {!last && !blind && unchecked.length > 0 && (
        <Disclosure
          label={tk.signOut.unchecked.more(unchecked.length)}
          className="grid justify-items-start gap-2"
          buttonClassName="text-sm text-pretty text-foreground"
        >
          {spaces}
        </Disclosure>
      )}
      {!last && !blind && (
        <div className="grid gap-1.5 text-xs text-pretty text-muted-foreground">
          <Reveal open={note !== ''}>
            <p id="sign-out-note" className="text-foreground">
              {note}
            </p>
          </Reveal>
          {ofDevice ? (
            <>
              <p>{tk.signOut.cannotStay}</p>
              {exports && others && <p>{tk.signOut.othersStay}</p>}
              {/* (Before a round of sending the line under the title says it.) */}
              {left && <p>{tk.signOut.gone}</p>}
            </>
          ) : (
            <p>{keeps ? words.about : words.keepsNot}</p>
          )}
        </div>
      )}
      <AlertDialogFooter>
        <Swap on={phase.is} className="flex min-w-full flex-wrap items-center justify-end gap-(--press-gap)">
          {asking ? (
            <Fragment key="answers">
              {!newer && (
                <AlertDialogAction
                  type="button"
                  variant="destructive"
                  className={touchHit}
                  data-answer="delete"
                  onClick={() => signOutAsk.answer('delete')}
                >
                  {last ? tk.signOut.broken.delete : words.delete}
                </AlertDialogAction>
              )}
              {last ? (
                <AlertDialogAction
                  ref={keep}
                  type="button"
                  variant="outline"
                  className={touchHit}
                  data-answer="keep"
                  onClick={() => {
                    signOutAsk.answer(null)
                    signOutAsk.close()
                  }}
                >
                  {tk.signOut.broken.stay}
                </AlertDialogAction>
              ) : exports || !ofDevice ? (
                <AlertDialogAction
                  ref={keep}
                  type="button"
                  variant="outline"
                  className={touchHit}
                  data-answer={exports ? 'export' : 'keep'}
                  disabled={!keeps && !exports}
                  onClick={() => signOutAsk.answer(exports ? 'export' : 'keep')}
                >
                  {exports ? tk.signOut.export : words.keep}
                </AlertDialogAction>
              ) : null}
              {newer === 'leaves' && (
                <AlertDialogAction
                  type="button"
                  className={touchHit}
                  data-answer="leave"
                  onClick={() => signOutAsk.answer('leave')}
                >
                  {tk.signOut.newer.leave}
                </AlertDialogAction>
              )}
              {!last && !blind && (
                <AlertDialogAction
                  ref={send}
                  type="button"
                  className={touchHit}
                  data-answer="send"
                  disabled={!maySend}
                  aria-describedby={note ? 'sign-out-note' : undefined}
                  onClick={() => signOutAsk.answer('send')}
                >
                  {left ? words.sendAgain : words.send}
                </AlertDialogAction>
              )}
            </Fragment>
          ) : (
            <Fragment key="working">
              <span role="status" className="mr-auto flex items-center gap-2 text-sm text-muted-foreground">
                <Spinner />
                {phase.is === 'sending' ? words.sending(phase.at, phase.of) : words.leaving}
              </span>
              {/* (It stays where it cannot be pressed, so that the foot keeps its height.) */}
              <AlertDialogAction
                ref={stop}
                type="button"
                variant="outline"
                className={touchHit}
                data-answer="stop"
                busy={stopping && words.stop}
                disabled={!asking && !phase.stop}
                onClick={() => !asking && phase.stop?.()}
              >
                {words.stop}
              </AlertDialogAction>
            </Fragment>
          )}
        </Swap>
      </AlertDialogFooter>
      {asking && (
        <CornerRoom>
          <AlertDialogCancel
            ref={close}
            variant="ghost"
            size="icon-sm"
            className={`absolute top-2 right-(--press-side) ${touchHit}`}
            data-answer="close"
            aria-label={t.common.close}
          >
            <X />
          </AlertDialogCancel>
        </CornerRoom>
      )}
    </QuestionFrame>
  )
}
