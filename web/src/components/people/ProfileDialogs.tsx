import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, ApiError, saveAccountLanguage } from '@/api/client'
import { applyUser, keys, useAuthProviders } from '@/api/hooks'
import type { AccountInfo, User } from '@/api/types'
import { Field, FormMessage } from '@/components/auth/Field'
import { PictureActions } from '@/components/settings/PictureSection'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { content, lang, languages, setLanguage, type Content } from '@/i18n'
import { keepMadeFor } from '@/lib/currentTenant'
import { tp } from '@/i18n/people'
import { ResponsiveDialog } from './ResponsiveDialog'
import { refusalOf } from '@/components/moderation/refusal'

function useStoreUser() {
  const qc = useQueryClient()
  // pending: the address that waits for its link ('' for none); left out, what the account says stays.
  return (user: User, pending?: string) => {
    qc.setQueryData<AccountInfo>(
      keys.account,
      (prev) => prev && { ...prev, user, ...(pending === undefined ? {} : { emailPending: pending || undefined }) },
    )
    applyUser(qc, user)
    // The addresses changed with it: the old primary may have stayed as another one.
    if (pending !== undefined) void qc.invalidateQueries({ queryKey: keys.account })
  }
}

type MadeFor = ReturnType<typeof keepMadeFor>

// What is said of the address after a save that changed it: a link was sent to the new one (when the server can mail), or
// another account holds it without having proved it and the address stays as it was.
function useEmailResult() {
  const mailOn = useAuthProviders(true).data?.forgot === true
  return async (answer: { user: User; emailPending?: string }, madeFor: MadeFor): Promise<string> => {
    if (answer.emailPending) return tp.profile.emailPending(answer.emailPending)
    let sent = false
    if (mailOn && answer.user.email) {
      try {
        await madeFor(() => api.requestEmailVerify(lang))
        sent = true
      } catch {
        sent = false
      }
    }
    return answer.user.email === ''
      ? tp.profile.noEmail
      : sent
        ? tp.profile.emailSent(answer.user.email)
        : tp.profile.emailNotSent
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
  const emailResult = useEmailResult()
  // No link goes out from a server without mail: the field does not speak of one.
  const mailOn = useAuthProviders(true).data?.forgot === true
  const [name, setName] = useState(user.name)
  const [username, setUsername] = useState(user.username)
  const [email, setEmail] = useState(user.email)
  const [language, setLang] = useState<Content>(content)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [usernameError, setUsernameError] = useState('')
  const [nameError, setNameError] = useState('')
  const [result, setResult] = useState('')

  // The language is the browser's own choice; changing it reloads the page, so it is last.
  const finish = (madeFor: MadeFor = keepMadeFor()) => {
    if (language !== content) return setLanguage(language, () => madeFor(() => saveAccountLanguage(language)))
    onOpenChange(false)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || result) return
    const body: { name?: string; username?: string; email?: string } = {}
    if (name.trim() !== user.name) body.name = name.trim()
    if (username.trim() !== user.username) body.username = username.trim()
    const emailChanged = email.trim() !== user.email
    if (emailChanged) {
      // The server would take "" as removing the address; that is not something this dialog does by accident.
      if (email.trim() === '') return setError(tp.profile.emailRequired)
      body.email = email.trim()
    }
    setBusy(true)
    setError('')
    setUsernameError('')
    setNameError('')
    // What follows the save (a mail, the language) is for the person who pressed it.
    const madeFor = keepMadeFor()
    try {
      // One request: a refusal of any part leaves nothing half saved.
      if (Object.keys(body).length > 0) {
        const answer = await api.updateAccount(body)
        store(answer.user, emailChanged ? (answer.emailPending ?? '') : undefined)
        // An address of the account that was verified before needs no link.
        if (emailChanged && (answer.emailPending || !answer.user.emailVerified)) {
          setResult(await emailResult(answer, madeFor))
          setBusy(false)
          return
        }
      }
      finish(madeFor)
    } catch (err) {
      if (err instanceof ApiError && err.code === 'exists' && body.username) setUsernameError(tp.profile.usernameTaken)
      else if (err instanceof ApiError && (err.code === 'username_reserved' || err.code === 'username_change_limit'))
        setUsernameError(err.message)
      else if (err instanceof ApiError && err.code === 'content_refused')
        (refusalOf(err)?.field === 'username' ? setUsernameError : setNameError)(err.message)
      else setError(err instanceof ApiError ? err.message : tp.failed)
    }
    setBusy(false)
  }

  return (
    <ResponsiveDialog
      open={open}
      // Once the result is shown every way out is Done: the language chosen with the save still has to be applied.
      onOpenChange={(o) => (!o && result ? finish() : onOpenChange(o))}
      title={tp.profile.editProfile}
      footer={
        result ? (
          <Button type="button" onClick={() => finish()}>
            {tp.done}
          </Button>
        ) : (
          <>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {tp.cancel}
            </Button>
            <Button
              type="submit"
              form="edit-profile-form"
              busy={busy && tp.profile.saving}
              disabled={name.trim() === ''}
            >
              {tp.profile.save}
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
          error={nameError}
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            setNameError('')
          }}
          autoComplete="name"
          autoFocus
          required
          disabled={result !== ''}
        />
        <Field
          label={tp.profile.username}
          help={tp.profile.usernameHelp}
          error={usernameError}
          value={username}
          onChange={(e) => {
            setUsername(e.target.value)
            setUsernameError('')
          }}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          disabled={result !== ''}
        />
        <Field
          label={tp.profile.email}
          help={mailOn ? tp.profile.changeEmailHelp : undefined}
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
            onChange={(e) => setLang(e.target.value as Content)}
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
        className="h-auto min-h-0 p-0 text-xs"
        busy={busy && tp.profile.emailWithdraw}
        onClick={() => void withdraw()}
      >
        {tp.profile.emailWithdraw}
      </Button>
      {error && <span className="basis-full text-destructive pb-fade">{error}</span>}
    </span>
  )
}
