// The place of somebody without an account among those who edit a page (docs/api.md, "Editing without signing in"):
// asked for before the first change, with the server's picture question when many edit.

import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { api, ApiError } from '@/api/client'
import type { CaptchaAnswer, CaptchaChallenge } from '@/api/types'
import { CaptchaField, type CaptchaState } from '@/components/auth/Captcha'
import { FormNotice } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { draftRefFor, draftsToOpen, sharedDraftId } from '@/editor/draftStore'
import { failureText } from '@/lib/failure'
import { docToMarkdown } from '@/markdown'
import { t } from '@/i18n'
import { tgu } from '@/i18n/guests'

// Whose the copies are that this device keeps of what was typed without an account.
export const GUEST = 'guest'

// What was typed here without an account and never reached the server.
export function guestUnsent(space: string, page: string): string | null {
  const { local } = draftsToOpen(draftRefFor(GUEST, space, sharedDraftId(page)))
  if (!local || local.confirmed !== undefined) return null
  try {
    const text = local.bodyText ?? (local.bodyJson ? docToMarkdown(local.bodyJson) : '')
    return text.trim() ? text : null
  } catch {
    return null // the editor says so of one that this version cannot read
  }
}

const questionOf = (e: unknown): CaptchaChallenge | undefined =>
  e instanceof ApiError && e.code === 'captcha_required'
    ? (e.body as { captcha?: CaptchaChallenge } | undefined)?.captcha
    : undefined
const limitText = (e: unknown): string | undefined => {
  if (!(e instanceof ApiError) || e.code !== 'guest_limit') return undefined
  const { reason } = (e.body ?? {}) as { reason?: string }
  return reason === 'full' ? tgu.page.limit.full : tgu.page.limit.place
}

export interface GuestPlace {
  // Asks for a place, and says whether there is one. `quiet`: a refusal is not said, and no question is put.
  enter: (quiet?: boolean) => Promise<boolean>
  // A save was refused for want of an answer: the question that came with the refusal is put, unless it was put away
  // before; then it waits for `tryAgain`.
  askAgain: (refusal: unknown) => void
  tryAgain: () => void
  busy: boolean
  dialog: ReactNode
}

// `onPlace`: there is one now.
export function useGuestPlace(space: string, page: string, onPlace: () => void | Promise<unknown>): GuestPlace {
  const [busy, setBusy] = useState(false)
  const [question, setQuestion] = useState<CaptchaChallenge | null>(null)
  const [open, setOpen] = useState(false)
  const [again, setAgain] = useState(false)
  const [failed, setFailed] = useState('')
  const running = useRef(false)
  const putAway = useRef(false)

  const ask = async (answer?: CaptchaAnswer, quiet = false) => {
    if (running.current) return false
    running.current = true
    setBusy(true)
    try {
      await api.enterAsGuest(space, page, answer)
      await onPlace()
      putAway.current = false
      setOpen(false)
      return true
    } catch (e) {
      const next = questionOf(e)
      const why = limitText(e) ?? t.fmt.labeled(tgu.page.failed, failureText(e))
      if (next?.required) {
        setFailed(answer ? tgu.page.question.wrong : '')
        setQuestion(next)
        if (!quiet) setOpen(true)
      } else if (answer) setFailed(why)
      else if (!quiet) toast.error(why)
      return false
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return {
    enter: (quiet) => {
      setAgain(false)
      return ask(undefined, quiet)
    },
    askAgain: (refusal) => {
      const next = questionOf(refusal)
      if (!next || putAway.current) return
      setAgain(true)
      setFailed('')
      setQuestion(next)
      setOpen(true)
    },
    tryAgain: () => {
      putAway.current = false
    },
    busy,
    dialog: (
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!v) putAway.current = true
          setOpen(v)
        }}
      >
        <DialogContent sheet>
          {question && (
            <Question
              question={question}
              text={again ? tgu.page.resume : ''}
              failed={failed}
              busy={busy}
              onAnswer={(answer) => void ask(answer)}
              onOther={() => ask().then(() => undefined)}
            />
          )}
        </DialogContent>
      </Dialog>
    ),
  }
}

function Question({
  question,
  text,
  failed,
  busy,
  onAnswer,
  onOther,
}: {
  question: CaptchaChallenge
  text: string
  failed: string
  busy: boolean
  onAnswer: (answer: CaptchaAnswer) => void
  onOther: () => Promise<void>
}) {
  const form = useId()
  // What was typed goes with the picture it was typed for.
  const [typed, setTyped] = useState({ id: question.id, answer: '' })
  const answer = typed.id === question.id ? typed.answer : ''
  const value = () => (question.id && answer.trim() ? { id: question.id, answer: answer.trim() } : undefined)
  const captcha: CaptchaState = {
    challenge: question,
    required: true,
    loading: busy,
    loadError: '',
    later: false,
    asked: true,
    answer,
    setAnswer: (v) => setTyped({ id: question.id, answer: v }),
    setToken: () => {},
    resets: 0,
    refresh: onOther,
    askFor: () => {},
    value,
    missing: value() === undefined,
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const v = value()
    if (v && !busy) onAnswer(v)
  }
  return (
    <form id={form} onSubmit={submit} className="flex min-w-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{tgu.page.question.title}</DialogTitle>
        {text && <DialogDescription>{text}</DialogDescription>}
      </DialogHeader>
      <CaptchaField captcha={captcha} disabled={busy} />
      <FormNotice>{failed}</FormNotice>
      <DialogFooter>
        <Button type="submit" busy={busy} disabled={captcha.missing}>
          {tgu.page.question.confirm}
        </Button>
      </DialogFooter>
    </form>
  )
}
