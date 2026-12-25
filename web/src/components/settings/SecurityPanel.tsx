import { useContext, useEffect, useRef, useState, type FormEvent } from 'react'
import { KeyRound } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError } from '@/api/client'
import { keys, useAccount, useSession } from '@/api/hooks'
import type { AccountInfo } from '@/api/types'
import { ssoErrorMessage } from '@/pages/auth/LoginPage'
import { Field, FormMessage } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'
import { SignedInDevices } from './SignedInDevices'
import { SignInMethods } from './SignInMethods'
import { SECTION_STACK } from '@/lib/density'
import { PageShown } from '@/components/ui/page-shown'
import { Reveal } from '@/components/ui/motion'

// Security (accounts mode only): the account's one list of sign-in methods, with the password form opening from
// its password row.
export function SecurityPanel() {
  const session = useSession()
  const account = useAccount(session.data?.mode === 'accounts' && !!session.data.user)
  if (account.isPending || !session.data) return <SectionSkeleton />
  if (account.isError)
    return (
      <ErrorState
        error={account.error}
        message={t.fmt.labeled(t.settings.loadFailed, account.error.message)}
        onRetry={() => void account.refetch()}
      />
    )
  return (
    <div className={`flex flex-col ${SECTION_STACK}`}>
      <Sections account={account.data} />
    </div>
  )
}

function Sections({ account }: { account: AccountInfo }) {
  const [params, setParams] = useSearchParams()
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [passwordBusy, setPasswordBusy] = useState(false)
  const has = account.hasPassword
  // `?sso_error=` from a link that failed at the provider: shown once, then taken out of the address.
  const [linkError] = useState(() => ssoErrorMessage(params.get('sso_error')))
  useEffect(() => {
    if (params.has('sso_error'))
      setParams(
        (p) => {
          const next = new URLSearchParams(p)
          next.delete('sso_error')
          return next
        },
        { replace: true },
      )
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const messageRef = useRef<HTMLParagraphElement>(null)
  // Unseen until the page is there (ui/page-gate), where nothing takes the focus.
  const shown = useContext(PageShown)
  useEffect(() => {
    if (shown && linkError) messageRef.current?.focus()
  }, [shown, linkError])
  return (
    <>
      <Reveal open={!!linkError}>
        {linkError && (
          <FormMessage focusRef={messageRef}>{t.fmt.labeled(ts.identities.linkFailed, linkError)}</FormMessage>
        )}
      </Reveal>
      <SignInMethods account={account} onPassword={() => setPasswordOpen(true)} />
      <SignedInDevices />
      <Dialog open={passwordOpen} onOpenChange={setPasswordOpen}>
        <DialogContent sheet>
          <DialogHeader>
            <DialogTitle>{has ? t.settings.changePassword : t.settings.setPassword}</DialogTitle>
            <DialogDescription className="sr-only">
              {has ? t.settings.passwordIsSet : t.settings.setHelp}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <PasswordForm
              account={account}
              formId={PASSWORD_FORM}
              onBusy={setPasswordBusy}
              onDone={(message) => {
                setPasswordOpen(false)
                toast.success(message)
              }}
            />
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPasswordOpen(false)}>
              {t.settings.cancel}
            </Button>
            <Button type="submit" form={PASSWORD_FORM} disabled={passwordBusy}>
              {has ? t.settings.changePassword : t.settings.setPassword}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

// The form is built when the dialog opens and dropped when it closes, so it
// starts empty each time.
const PASSWORD_FORM = 'password-form'

// With a `formId` the form has no button of its own: the one who places it puts the submit button elsewhere (a dialog's
// footer) with that `form`, and hears of the form being busy by `onBusy`.
export function PasswordForm({
  account,
  onDone,
  formId,
  onBusy,
}: {
  account: AccountInfo
  onDone: (message: string) => void
  formId?: string
  onBusy?: (busy: boolean) => void
}) {
  const qc = useQueryClient()
  const has = account.hasPassword
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => onBusy?.(busy), [busy, onBusy])
  const [error, setError] = useState('')
  const [fieldError, setFieldError] = useState<{ current?: string; password?: string }>({})

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setError('')
    const problems: typeof fieldError = {}
    if (next.length < 8) problems.password = t.auth.tooShort
    else if (next !== again) problems.password = t.auth.mismatch
    setFieldError(problems)
    if (Object.keys(problems).length) return
    setBusy(true)
    try {
      // `current` is left out when the account has no password yet.
      await api.changePassword(has ? { current, new: next } : { new: next })
      if (!has) qc.setQueryData<AccountInfo>(keys.account, (prev) => prev && { ...prev, hasPassword: true })
      onDone(has ? t.settings.done : t.settings.doneSet)
      return
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) setFieldError({ current: t.settings.wrongCurrent })
      else if (err instanceof ApiError && err.code === 'invalid') setFieldError({ password: err.message })
      else setError(err instanceof ApiError ? err.message : t.auth.failed)
    }
    setBusy(false)
  }

  return (
    <form id={formId} className="flex flex-col gap-4" onSubmit={(e) => void submit(e)} noValidate>
      {/* Lets a password manager tie the new password to this account. */}
      <input type="text" name="username" autoComplete="username" value={account.user.username} readOnly hidden />
      {has && (
        <Field
          label={t.settings.current}
          error={fieldError.current}
          type="password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          autoComplete="current-password"
          required
        />
      )}
      <Field
        label={t.settings.newPassword}
        help={t.auth.passwordHelp}
        error={fieldError.password}
        type="password"
        value={next}
        onChange={(e) => setNext(e.target.value)}
        autoComplete="new-password"
        required
      />
      <Field
        label={t.auth.confirmPassword}
        type="password"
        value={again}
        onChange={(e) => setAgain(e.target.value)}
        autoComplete="new-password"
        required
      />
      <Reveal open={!!error}>
        <FormMessage>{error}</FormMessage>
      </Reveal>
      {formId === undefined && (
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={busy}>
            <KeyRound aria-hidden="true" />
            {has ? t.settings.changePassword : t.settings.setPassword}
          </Button>
        </div>
      )}
    </form>
  )
}
