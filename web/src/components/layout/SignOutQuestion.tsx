import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from 'react'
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
import { Disclosure } from '@/components/ui/disclosure'
import { Reveal, Swap } from '@/components/ui/motion'
import { QuestionFrame, takeTurn } from '@/components/ui/question'
import type { UnsentText } from '@/editor/unsentOf'
import { t } from '@/i18n'
import { tk } from '@/i18n/kept'
import { tsi } from '@/i18n/sharedIn'
import { ttd } from '@/i18n/todos'
import { touchHit } from '@/lib/touch'
import { cn } from '@/lib/utils'
import { BESIDE, NAMED, signOutAsk, UNCHECKED, type Asks, type Shown } from './signOutAsk'

// The question before somebody signs out with texts on this device that the server does not have: send them first, keep
// them here, or delete them. Closing it means that they do not sign out. It names three at most, so with a hundred it is as
// small as with four, and changes of kept spaces only when asked. The spaces that could not be looked at are all named, in
// a list that scrolls by itself. What each answer does is decided in useSignOut.
// The same question asks, of an app that could not sign out, whether to delete what is on this device and sign out.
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

function Asked({ shown: { asks, phase }, open }: { shown: Shown; open: boolean }) {
  const words = t.unsent.signOut
  const away = useSyncExternalStore(connection.subscribe, () => connection.state() === 'away')
  const { left, keeps, held, exports, changed = false, broken = false } = asks
  const unchecked = asks.texts.filter((x) => x.id.startsWith(UNCHECKED))
  const texts = asks.texts.filter((x) => !x.id.startsWith(UNCHECKED))
  const n = texts.length
  // Nothing is known of but them.
  const blind = !broken && n === 0
  // Changes of kept spaces are among them.
  const ofDevice = asks.texts.some((x) => x.kind === 'device')
  const asking = phase.is === 'asking'
  const others = texts.some((x) => x.kind !== 'device')
  // The ones that failed are the news.
  const named = (left ? [...texts].sort((a, b) => Number(b.goes === 'send') - Number(a.goes === 'send')) : texts).slice(
    0,
    NAMED,
  )
  const stay = texts.filter((x) => x.goes === 'stays').length
  const why = broken || blind ? '' : noSending({ ...asks, texts }, away)
  const maySend = !broken && !held && !away && stay < n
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
      <ul className={cn('grid text-sm', left ? 'gap-2' : 'gap-1')} data-slot="sign-out-texts">
        {named.map((x) => (
          <li key={x.id} className="min-w-0">
            <p className={cn('truncate', !left && 'text-muted-foreground')}>{nameOf(x)}</p>
            {left && (
              <p className="text-xs text-muted-foreground">
                {words.why[x.goes === 'stays' ? 'stays' : (left.get(x.id) ?? 'now')]}
              </p>
            )}
          </li>
        ))}
        {n > named.length && (
          <li className="text-muted-foreground">{(ofDevice ? tk.signOut : words).more(n - named.length)}</li>
        )}
      </ul>
    </Swap>
  )

  const spaces = (
    <ul
      className="grid max-h-[min(14rem,35dvh)] w-full gap-1 overflow-y-auto overscroll-contain text-sm text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      data-slot="sign-out-unchecked"
      tabIndex={unchecked.length > NAMED ? 0 : undefined}
    >
      {unchecked.map((x) => (
        <li key={x.id} className="min-w-0 [overflow-wrap:anywhere]">
          {x.name || t.editor.untitled}
        </li>
      ))}
    </ul>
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
        <AlertDialogTitle className="[overflow-wrap:anywhere]">
          <Swap on={`${broken} ${!!left} ${n}`}>
            {broken
              ? tk.signOut.broken.title
              : blind
                ? tk.signOut.unchecked.title
                : left
                  ? words.leftTitle(n)
                  : (ofDevice ? tk.signOut : words).title(n)}
          </Swap>
        </AlertDialogTitle>
        <AlertDialogDescription>
          <Swap on={`${broken} ${blind} ${!!left}`}>
            {broken
              ? tk.signOut.broken.help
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
      {changed && !broken && (
        <p className="text-sm text-pretty" data-slot="sign-out-changed">
          {tk.signOut.changed}
        </p>
      )}
      {broken ? null : blind ? (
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
      {!broken && !blind && unchecked.length > 0 && (
        <Disclosure
          label={tk.signOut.unchecked.more(unchecked.length)}
          className="grid justify-items-start gap-2"
          buttonClassName="text-sm text-pretty text-foreground"
        >
          {spaces}
        </Disclosure>
      )}
      {!broken && !blind && (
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
              <AlertDialogAction
                type="button"
                variant="destructive"
                className={touchHit}
                data-answer="delete"
                onClick={() => signOutAsk.answer('delete')}
              >
                {broken ? tk.signOut.broken.delete : words.delete}
              </AlertDialogAction>
              {broken || exports || !ofDevice ? (
                <AlertDialogAction
                  ref={keep}
                  type="button"
                  variant="outline"
                  className={touchHit}
                  data-answer={exports ? 'export' : 'keep'}
                  disabled={!broken && !keeps && !exports}
                  onClick={() => {
                    if (!broken) return signOutAsk.answer(exports ? 'export' : 'keep')
                    signOutAsk.answer(null)
                    signOutAsk.close()
                  }}
                >
                  {broken ? tk.signOut.broken.stay : exports ? tk.signOut.export : words.keep}
                </AlertDialogAction>
              ) : null}
              {!broken && !blind && (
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
      )}
    </QuestionFrame>
  )
}
