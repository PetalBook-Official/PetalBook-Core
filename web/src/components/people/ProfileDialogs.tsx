import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from '@/api/client'
import { keys, useAuthProviders } from '@/api/hooks'
import type { AccountInfo, SessionInfo, User } from '@/api/types'
import { Field, FormMessage } from '@/components/auth/Field'
import { PictureActions } from '@/components/settings/PictureSection'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { isLang, lang, languages, setLanguage } from '@/i18n'
import { tp } from '@/i18n/people'
import { mailLang } from '@/pages/auth/MailPages'
import { ResponsiveDialog } from './ResponsiveDialog'

function useStoreUser() {
  const qc = useQueryClient()
  // pending: the address that waits for its link ('' for none); left out, what the account says stays.
  return (user: User, pending?: string) => {
    qc.setQueryData<AccountInfo>(
      keys.account,
      (prev) => prev && { ...prev, user, ...(pending === undefined ? {} : { emailPending: pending || undefined }) },
    )
    qc.setQueryData<SessionInfo>(keys.session, (prev) => prev && { ...prev, user: { ...prev.user!, ...user } })
  }
}

// Changing the address: the new one is verified (a link is sent when the server can mail), the old one is told. Says
// what happened in words ('' when nothing was changed), and throws the server's refusal.
function useEmailChange() {
  const store = useStoreUser()
  const mailOn = useAuthProviders(true).data?.forgot === true
  return async (email: string): Promise<string> => {
    const answer = await api.updateAccount({ email })
    const next = answer.user
    store(next, answer.emailPending ?? '')
    // Another account holds the address without having proved it: its link was sent, and the address stays as it was.
    if (answer.emailPending) return tp.profile.emailPending(answer.emailPending)
    let sent = false
    if (mailOn && next.email) {
      try {
        await api.requestEmailVerify(mailLang())
        sent = true
      } catch {
        sent = false
      }
    }
    return next.email === '' ? tp.profile.noEmail : sent ? tp.profile.emailSent(next.email) : tp.profile.emailNotSent
  }
}

// Editing who the person is: name, username, email and language. The avatar is the picture control itself (pressing it
// opens the chooser; without an uploaded picture it is made from the name). The password stays in Security. A new
// address is asked to verify: the words about that stay in the dialog until Done. Mounted only while open, so it starts
// from what is saved.
export function EditProfileDialog(props: { user: User; open: boolean; onOpenChange: (open: boolean) => void }) {
  return props.open ? <EditProfileInner {...props} /> : null
}

function EditProfileInner({
  user,
  open,
  onOpenChange,
}: {
  user: User
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const store = useStoreUser()
  const changeEmail = useEmailChange()
  const [name, setName] = useState(user.name)
  const [username, setUsername] = useState(user.username)
  const [email, setEmail] = useState(user.email)
  const [language, setLang] = useState(lang)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState('')

  // The language is the browser's own choice; changing it reloads the page, so it is last.
  const finish = () => {
    if (isLang(language) && language !== lang) return setLanguage(language)
    onOpenChange(false)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || result) return
    const body: { name?: string; username?: string } = {}
    if (name.trim() !== user.name) body.name = name.trim()
    if (username.trim() !== user.username) body.username = username.trim()
    setBusy(true)
    setError('')
    try {
      if (Object.keys(body).length > 0) store((await api.updateAccount(body)).user)
      if (email.trim() !== user.email) {
        setResult(await changeEmail(email.trim()))
        setBusy(false)
        return
      }
      finish()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tp.failed)
    }
    setBusy(false)
  }

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={tp.profile.editProfile}
      footer={
        result ? (
          <Button type="button" onClick={finish}>
            {tp.done}
          </Button>
        ) : (
          <>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {tp.cancel}
            </Button>
            <Button type="submit" form="edit-profile-form" disabled={busy || name.trim() === ''}>
              {busy ? tp.profile.saving : tp.profile.save}
            </Button>
          </>
        )
      }
    >
      <form id="edit-profile-form" className="grid gap-4 py-1" onSubmit={(e) => void submit(e)} noValidate>
        <PictureActions user={user}>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">{tp.profile.avatar}</div>
            <p className="text-xs text-muted-foreground">{tp.profile.avatarNote}</p>
          </div>
        </PictureActions>
        <Field
          label={tp.profile.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
          autoFocus
          required
          disabled={result !== ''}
        />
        <Field
          label={tp.profile.username}
          help={tp.profile.usernameHelp}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          disabled={result !== ''}
        />
        <Field
          label={tp.profile.email}
          help={tp.profile.changeEmailHelp}
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          disabled={result !== ''}
        />
        <div className="grid gap-1.5 sm:max-w-56">
          <Label htmlFor="edit-profile-language">{tp.profile.language}</Label>
          <NativeSelect
            id="edit-profile-language"
            value={language}
            disabled={result !== ''}
            onChange={(e) => setLang(e.target.value as typeof lang)}
          >
            {languages.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <FormMessage>{error}</FormMessage>
        <FormMessage tone="info">{result}</FormMessage>
      </form>
    </ResponsiveDialog>
  )
}

// The line under the address while a claim waits for its link: what it waits on, and a way to give it up (the
// current address again withdraws it).
export function PendingEmail({ user, pending }: { user: User; pending: string }) {
  const store = useStoreUser()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const withdraw = async () => {
    setBusy(true)
    setError('')
    try {
      store((await api.updateAccount({ email: user.email })).user, '')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : tp.failed)
      setBusy(false)
    }
  }
  return (
    <span
      className="flex basis-full flex-wrap items-center gap-x-2 text-xs text-muted-foreground"
      data-slot="email-pending"
    >
      <span className="min-w-0 break-all">{tp.profile.emailWaiting(pending)}</span>
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto p-0 text-xs"
        disabled={busy}
        onClick={() => void withdraw()}
      >
        {tp.profile.emailWithdraw}
      </Button>
      {error && <span className="basis-full text-destructive">{error}</span>}
    </span>
  )
}
