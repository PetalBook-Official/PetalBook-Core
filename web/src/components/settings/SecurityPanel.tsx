import { useContext, useEffect, useRef, useState, type FormEvent } from 'react'
import { KeyRound } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, ApiError } from '@/api/client'
import { keys, useAccount, useSession } from '@/api/hooks'
import type { AccountInfo } from '@/api/types'
import { ssoErrorMessage } from '@/pages/auth/LoginPage'
import { Field, FormMessage } from '@/components/auth/Field'
import { signInFailure } from '@/components/auth/signInFailure'
import { useParamOnce } from '@/lib/useParamOnce'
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
import { tr } from '@/i18n/reverify'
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
  const [passwordOpen, setPasswordOpen] = useState(false)
  // `?sso_error=` from a link that failed at the provider, and `?reverify_error=` from a verification that did: shown
  // once.
  const linkError = ssoErrorMessage(useParamOnce('sso_error'))
  const verifyError = useParamOnce('reverify_error')
  const failure = linkError
    ? t.fmt.labeled(ts.identities.linkFailed, linkError)
    : verifyError && t.fmt.labeled(tr.providerFailed, signInFailure(verifyError))
  const messageRef = useRef<HTMLParagraphElement>(null)
  // Unseen until the page is there (ui/page-gate), where nothing takes the focus.
  const shown = useContext(PageShown)
  useEffect(() => {
    if (shown && failure) messageRef.current?.focus()
  }, [shown, failure])
  return (
    <>
      <Reveal open={!!failure}>{failure && <FormMessage focusRef={messageRef}>{failure}</FormMessage>}</Reveal>
      <SignInMethods account={account} onPassword={() => setPasswordOpen(true)} />
      <SignedInDevices />
      <PasswordDialog account={account} open={passwordOpen} onOpenChange={setPasswordOpen} />
    </>
  )
}

// Changing the password, or setting the first one.
export function PasswordDialog({
  account,
  open,
  onOpenChange,
  onDone,
}: {
  account: AccountInfo
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone?: () => void
}) {
  const [busy, setBusy] = useState(false)
  const has = account.hasPassword
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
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
            onBusy={setBusy}
            onDone={(message) => {
              onOpenChange(false)
              toast.success(message)
              onDone?.()
            }}
          />
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {t.settings.cancel}
          </Button>
          <Button type="submit" form={PASSWORD_FORM} disabled={busy}>
            {has ? t.settings.changePassword : t.settings.setPassword}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// The form is built when the dialog opens and dropped when it closes, so it
// starts empty each time. It asks for the new password only: who the person is, the verification that the server asks
// for finds out (components/auth/ReverifyDialog).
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
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => onBusy?.(busy), [busy, onBusy])
  const [error, setError] = useState('')
  const [fieldError, setFieldError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setError('')
    const problem = next.length < 8 ? t.auth.tooShort : next !== again ? t.auth.mismatch : ''
    setFieldError(problem)
    if (problem) return
    setBusy(true)
    try {
      await api.changePassword(next)
      if (!has) {
        qc.setQueryData<AccountInfo>(keys.account, (prev) => prev && { ...prev, hasPassword: true })
        // Its row in the list of the ways to sign in is the server's.
        void qc.invalidateQueries({ queryKey: keys.account })
      }
      onDone(has ? t.settings.done : t.settings.doneSet)
      return
    } catch (err) {
      if (err instanceof ApiError && err.code === 'reverify_required') setError(tr.canceled)
      else if (err instanceof ApiError && err.code === 'invalid') setFieldError(err.message)
      else setError(err instanceof ApiError ? err.message : t.auth.failed)
    }
    setBusy(false)
  }

  return (
    <form id={formId} className="flex flex-col gap-4" onSubmit={(e) => void submit(e)} noValidate>
      {/* Lets a password manager tie the new password to this account. */}
      <input type="text" name="username" autoComplete="username" value={account.user.username} readOnly hidden />
      <Field
        label={t.settings.newPassword}
        help={t.auth.passwordHelp}
        error={fieldError}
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
          <Button type="submit" busy={busy && (has ? t.settings.changePassword : t.settings.setPassword)}>
            <KeyRound aria-hidden="true" />
            {has ? t.settings.changePassword : t.settings.setPassword}
          </Button>
        </div>
      )}
    </form>
  )
}
