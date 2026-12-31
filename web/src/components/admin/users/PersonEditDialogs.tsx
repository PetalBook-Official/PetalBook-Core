import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { adminApi } from '@/api/admin'
import { keys } from '@/api/hooks'
import type { User } from '@/api/types'
import { Field, FormNotice } from '@/components/auth/Field'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { tp } from '@/i18n/people'
import { useInScope } from '@/lib/scopedClient'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { Radio } from '@/components/ui/radio'

// Whether the organization's sign-in supplies this person's name and address: they have a connected sign-in. What it
// supplies may be overwritten the next time they sign in through it, so an edit made here may not last.
export function isManaged(u: Pick<User, 'sso'>): boolean {
  return (u.sso ?? 0) > 0
}

function Managed() {
  return (
    <div className="grid gap-1">
      <Badge variant="secondary" className="w-fit">
        {tp.admin.managed}
      </Badge>
      <p className="text-xs text-muted-foreground">{tp.admin.managedWarn}</p>
    </div>
  )
}

function useAfterEdit() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: keys.users })
}

function errorOf(e: unknown): string {
  return e instanceof ApiError ? e.message : tp.failed
}

interface DialogProps {
  u: User
  open: boolean
  onOpenChange: (open: boolean) => void
}

// An administrator edits who a person is: name, username and address. The person is told, and what was there is in the
// audit log. The name and the username go in one request and the address in another, and only when it changed: the
// address has its own consequences (it must be verified again, the old one is told), its own refusals (`email_taken`),
// and its own way of being set (a link to verify, or marked verified). A refusal is said under the field it is about, and
// what was saved before it stays saved: the dialog does not send it a second time.
export function EditPersonDialog(props: DialogProps) {
  return props.open ? <EditPersonInner {...props} /> : null
}

function EditPersonInner({ u, open, onOpenChange }: DialogProps) {
  const inScope = useInScope()
  const after = useAfterEdit()
  const [name, setName] = useState(u.name)
  const [username, setUsername] = useState(u.username)
  const [email, setEmail] = useState(u.email)
  const [mode, setMode] = useState<'verify' | 'mark'>('verify')
  // What the server holds of the name and username now: after a save they are the saved values, so a second try
  // after a refused address sends only the address.
  const [saved, setSaved] = useState({ name: u.name, username: u.username })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [usernameError, setUsernameError] = useState('')
  const [emailError, setEmailError] = useState('')
  const [kept, setKept] = useState(false)
  const [result, setResult] = useState('')
  const managed = isManaged(u)
  const emailChanged = email.trim() !== u.email

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || result) return
    setError('')
    setUsernameError('')
    setEmailError('')
    // The server would take "" as removing the address; that is not something this dialog does by accident.
    if (emailChanged && email.trim() === '' && u.email !== '') return setEmailError(tp.profile.emailRequired)
    const body: { name?: string; username?: string } = {}
    if (name.trim() !== saved.name) body.name = name.trim()
    if (username.trim() !== saved.username) body.username = username.trim()
    const withEmail = emailChanged && email.trim() !== ''
    if (Object.keys(body).length === 0 && !withEmail) return onOpenChange(false)
    setBusy(true)
    try {
      if (Object.keys(body).length > 0) {
        try {
          await inScope(() => adminApi.updateUser(u.id, body))
        } catch (err) {
          if (err instanceof ApiError && err.code === 'exists') setUsernameError(tp.profile.usernameTaken)
          else if (err instanceof ApiError && err.code === 'username_reserved') setUsernameError(err.message)
          else setError(errorOf(err))
          return
        }
        setKept(true)
        setSaved({ name: name.trim(), username: username.trim() })
        await after()
      }
      if (!withEmail) {
        toast.success(tp.admin.edited)
        return onOpenChange(false)
      }
      try {
        const r = await inScope(() => adminApi.updateUser(u.id, { email: email.trim(), emailMode: mode }))
        await after()
        setResult(
          mode === 'mark' || r.verification === undefined
            ? tp.admin.edited
            : r.verification === 'sent'
              ? tp.admin.emailSent(r.user.email)
              : tp.admin.emailNotSent,
        )
      } catch (err) {
        setEmailError(errorOf(err))
      }
    } finally {
      setBusy(false)
    }
  }

  const done = result !== ''
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={tp.profile.editProfile}
      footer={
        done ? (
          <Button type="button" onClick={() => onOpenChange(false)}>
            {tp.done}
          </Button>
        ) : (
          <>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {tp.cancel}
            </Button>
            <Button
              type="submit"
              form="edit-person-form"
              busy={busy && tp.profile.saving}
              disabled={name.trim() === ''}
            >
              {tp.profile.save}
            </Button>
          </>
        )
      }
    >
      <form id="edit-person-form" className="grid gap-4 py-1" onSubmit={(e) => void submit(e)} noValidate>
        <Field
          label={tp.profile.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
          required
          autoComplete="off"
          disabled={done}
        />
        <Field
          label={tp.profile.username}
          help={tp.profile.usernameHelp}
          error={usernameError}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          disabled={done}
        />
        <Field
          label={tp.profile.email}
          help={tp.admin.emailNote}
          error={emailError}
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="off"
          disabled={done}
        />
        {emailChanged && email.trim() !== '' && (
          <fieldset className="grid gap-2" disabled={done}>
            <legend className="mb-1 text-sm font-medium">{tp.admin.emailMode}</legend>
            {(
              [
                ['verify', tp.admin.modeVerify, tp.admin.modeVerifyHelp],
                ['mark', tp.admin.modeMark, tp.admin.modeMarkHelp],
              ] as const
            ).map(([value, label, help]) => (
              <label key={value} className={`${CHECK_LABEL} min-h-10 gap-x-3 text-sm`}>
                <Radio
                  name="email-mode"
                  className={CHECK_LINE}
                  checked={mode === value}
                  onChange={() => setMode(value)}
                />
                <span className="min-w-0">
                  {label}
                  <span className="block text-xs text-muted-foreground">{help}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {managed && <Managed />}
        <FormNotice>{error}</FormNotice>
        <FormNotice tone="info">{kept && emailError !== '' && tp.admin.profileSaved}</FormNotice>
        <FormNotice tone="info">{result}</FormNotice>
      </form>
    </ResponsiveDialog>
  )
}

// A password the administrator types for the person. It is never shown again; they must replace it at their next
// sign-in and their sessions end now.
export function TemporaryPasswordDialog(props: DialogProps) {
  return props.open ? <TemporaryPasswordInner {...props} /> : null
}

function TemporaryPasswordInner({ u, open, onOpenChange }: DialogProps) {
  const inScope = useInScope()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await inScope(() => adminApi.setTemporaryPassword(u.id, password))
      toast.success(tp.admin.temporaryDone)
      onOpenChange(false)
    } catch (err) {
      setError(errorOf(err))
    }
    setBusy(false)
  }

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={tp.admin.temporaryTitle}
      description={tp.admin.temporaryHelp}
      footer={
        <>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            {tp.cancel}
          </Button>
          <Button
            type="submit"
            form="temporary-password-form"
            busy={busy && tp.profile.saving}
            disabled={password.length < 8}
          >
            {tp.admin.temporarySet}
          </Button>
        </>
      }
    >
      <form id="temporary-password-form" className="grid gap-4 py-1" onSubmit={(e) => void submit(e)} noValidate>
        <Field
          label={tp.admin.temporaryField}
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          autoFocus
        />
        <FormNotice>{error}</FormNotice>
      </form>
    </ResponsiveDialog>
  )
}
