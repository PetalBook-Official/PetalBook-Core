import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Ellipsis, MailCheck, Plus, Star, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { api, ApiError } from '@/api/client'
import { applyUser, keys, useAuthProviders } from '@/api/hooks'
import type { AccountEmail, AccountInfo } from '@/api/types'
import { Field, FormMessage } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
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
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useIsMobile } from '@/hooks/use-mobile'
import { lang, t } from '@/i18n'
import { isKnown, isOn, SITE_PLACE, usePresence } from '@/lib/known'
import { cn } from '@/lib/utils'
import { tm } from '@/i18n/mail'
import { SettingsSection } from './SettingsParts'
import { ROW_LIST } from '@/lib/listRow'
import { Reveal, Rows } from '@/components/ui/motion'
import { SkeletonInline } from '@/components/ui/skeleton-inline'

// What an address is: primary, and verified, not verified or only marked by an administrator. Shared by the person's
// own list and an administrator's read-only view of it.
export function EmailBadges({ e }: { e: AccountEmail }) {
  if (e.pending)
    return (
      <Badge variant="outline" title={tm.emails.pendingHelp}>
        {tm.emails.pending}
      </Badge>
    )
  return (
    <>
      {e.primary && <Badge>{tm.emails.primary}</Badge>}
      {e.verified && e.markedByAdmin ? (
        <Badge variant="outline" title={tm.emails.markedHelp}>
          {tm.emails.marked}
        </Badge>
      ) : (
        <Badge variant={e.verified ? 'secondary' : 'outline'}>
          {e.verified ? tm.emails.verified : tm.emails.unverified}
        </Badge>
      )}
      {e.undeliverable && <Badge variant="outline">{tm.emails.undeliverable}</Badge>}
    </>
  )
}

// An administrator's view of a person's addresses: the same list, nothing to change.
export function EmailList({ emails }: { emails: AccountEmail[] }) {
  return (
    <Rows className={`${ROW_LIST} empty:hidden`} aria-label={tm.emails.title} data-slot="email-list">
      {emails.map((e) => (
        <li key={e.email} className="flex min-h-9 min-w-0 flex-wrap items-center gap-2 py-1" data-email={e.email}>
          <span className="min-w-0 text-sm break-all select-text">{e.email}</span>
          <EmailBadges e={e} />
        </li>
      ))}
    </Rows>
  )
}

// Hide My Email of Apple: an address that says nothing of whose it is and stops when the person ends the forwarding.
const isAppleRelay = (email: string) => email.toLowerCase().endsWith('@privaterelay.appleid.com')

const errorText = (err: unknown) => {
  if (!(err instanceof ApiError)) return tm.account.failed
  if (err.code === 'mail_not_configured') return tm.account.notConfigured
  if (err.code === 'rate_limited') return tm.account.rateLimited
  return err.message
}

// The person's addresses while their organization allows more than one (accounts.multipleEmails): the list with what
// each one is, asking for a link again, making a verified one primary, removing one that is not, and adding one.
export function EmailsSection({ account }: { account: AccountInfo }) {
  const qc = useQueryClient()
  const mobile = useIsMobile()
  // Whether the server can send a link: as it was the last time until it has answered. While it was never known what
  // depends on it keeps a placeholder, and if it cannot be had, says so in its place.
  const providers = useAuthProviders(true)
  const mail = usePresence('server.mail', providers.data?.forgot, SITE_PLACE)
  const unknown = !isKnown(mail)
  const waiting = unknown && !providers.isError
  const mailOn = isOn(mail)
  const noMail = mail === 'off'
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<AccountEmail | null>(null)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null)
  const emails = account.emails ?? []

  const refresh = () => qc.invalidateQueries({ queryKey: keys.account })
  const run = async (key: string, fn: () => Promise<void>) => {
    if (busy) return
    setBusy(key)
    setMessage(null)
    try {
      await fn()
    } catch (err) {
      setMessage({ tone: 'error', text: errorText(err) })
    }
    setBusy('')
  }
  const verify = (e: AccountEmail) =>
    run(`verify:${e.email}`, async () => {
      await (e.primary ? api.requestEmailVerify(lang) : api.resendEmailVerify(e.email, lang))
      setMessage({ tone: 'info', text: tm.emails.sent(e.email) })
    })
  const makePrimary = (e: AccountEmail) =>
    run(`primary:${e.email}`, async () => {
      const { user } = await api.makePrimaryEmail(e.email)
      applyUser(qc, user)
      await refresh()
      toast.success(tm.emails.madePrimary(e.email))
    })
  const remove = async () => {
    const target = removing
    setRemoving(null)
    if (!target) return
    await run(`remove:${target.email}`, async () => {
      await api.removeEmail(target.email)
      await refresh()
      toast.success(tm.emails.removed(target.email))
    })
  }

  return (
    <SettingsSection
      title={tm.emails.title}
      id="emails-heading"
      // Without mail nothing is sent: the help says so. With no address either, the line below says it all.
      description={
        waiting ? (
          <SkeletonInline className="box-decoration-clone">{tm.emails.help}</SkeletonInline>
        ) : noMail ? (
          emails.length ? (
            tm.emails.helpNoMail
          ) : undefined
        ) : mailOn ? (
          tm.emails.help
        ) : undefined
      }
    >
      {emails.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {waiting ? <SkeletonInline>{tm.emails.none}</SkeletonInline> : noMail ? tm.emails.noneNoMail : tm.emails.none}
        </p>
      )}
      {emails.length > 0 && (
        <Rows className={`${ROW_LIST} empty:hidden`} aria-label={tm.emails.title} data-slot="email-list">
          {emails.map((e) => {
            const pending = e.pending === true
            // A pending address is sent its message again.
            const canVerify = mailOn && (!e.verified || e.markedByAdmin === true)
            const verifyLabel = pending ? tm.emails.resend : tm.emails.verify
            const canPrimary = !pending && !e.primary && e.verified && e.markedByAdmin !== true
            const canRemove = !e.primary
            const any = canVerify || canPrimary || canRemove
            return (
              <li
                key={e.email}
                className="flex min-h-11 min-w-0 flex-wrap items-center gap-x-4 gap-y-2 py-1"
                data-email={e.email}
              >
                <div className="flex min-w-0 flex-1 basis-48 flex-wrap items-center gap-2">
                  <span className="min-w-0 text-sm font-medium break-all select-text">{e.email}</span>
                  <EmailBadges e={e} />
                </div>
                {any && mobile && (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      aria-label={tm.emails.actionsFor(e.email)}
                      disabled={busy !== ''}
                      className="inline-flex size-8 pointer-coarse:size-9 touch-hit shrink-0 items-center justify-center rounded-lg border text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-popup-open:bg-muted"
                    >
                      <Ellipsis aria-hidden="true" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-44">
                      {canVerify && (
                        <DropdownMenuItem className="min-h-10" onClick={() => void verify(e)}>
                          <MailCheck />
                          {verifyLabel}
                        </DropdownMenuItem>
                      )}
                      {canPrimary && (
                        <DropdownMenuItem className="min-h-10" onClick={() => void makePrimary(e)}>
                          <Star />
                          {tm.emails.makePrimary}
                        </DropdownMenuItem>
                      )}
                      {canRemove && (
                        <DropdownMenuItem className="min-h-10 text-destructive" onClick={() => setRemoving(e)}>
                          <Trash2 />
                          {tm.emails.removeAsk}
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                {any && !mobile && (
                  <div className="flex flex-wrap gap-2">
                    {canVerify && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        busy={busy === `verify:${e.email}` && tm.emails.sending}
                        disabled={busy !== ''}
                        aria-label={t.fmt.labeled(verifyLabel, e.email)}
                        onClick={() => void verify(e)}
                      >
                        <MailCheck aria-hidden="true" />
                        {verifyLabel}
                      </Button>
                    )}
                    {canPrimary && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        busy={busy === `primary:${e.email}` && tm.emails.makePrimary}
                        disabled={busy !== ''}
                        aria-label={t.fmt.labeled(tm.emails.makePrimary, e.email)}
                        onClick={() => void makePrimary(e)}
                      >
                        <Star aria-hidden="true" />
                        {tm.emails.makePrimary}
                      </Button>
                    )}
                    {canRemove && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy !== ''}
                        aria-label={t.fmt.labeled(tm.emails.remove, e.email)}
                        onClick={() => setRemoving(e)}
                      >
                        <Trash2 aria-hidden="true" />
                        {tm.emails.remove}
                      </Button>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </Rows>
      )}
      <Reveal open={emails.some((e) => e.undeliverable)}>
        <p className="text-sm text-muted-foreground" data-slot="undeliverable-hint">
          {tm.emails.undeliverableHelp}
        </p>
      </Reveal>
      {/* (Of an address that gets nothing, the line above says what to do.) */}
      <Reveal open={mailOn && emails.some((e) => e.primary && !e.undeliverable && isAppleRelay(e.email))}>
        <p className="text-sm text-muted-foreground" data-slot="relay-hint">
          {tm.emails.relayHelp}
        </p>
      </Reveal>
      <Reveal open={emails.some((e) => e.pending)}>
        <p className="text-xs text-muted-foreground">{tm.emails.pendingHelp}</p>
      </Reveal>
      <Reveal open={emails.some((e) => e.markedByAdmin)}>
        <p className="text-xs text-muted-foreground">{noMail ? tm.emails.markedHelpNoMail : tm.emails.markedHelp}</p>
      </Reveal>
      {waiting && (
        // The button's own size, so that nothing moves when it comes.
        <SkeletonInline className="inline-flex self-start rounded-lg">
          <span className={cn(buttonVariants({ variant: 'outline' }), 'invisible')}>
            <Plus />
            {tm.emails.add}
          </span>
        </SkeletonInline>
      )}
      {unknown && providers.isError && (
        <ErrorState
          message={providers.error.message}
          error={providers.error}
          onRetry={() => void providers.refetch()}
        />
      )}
      {mailOn && (
        <div className="pb-fade">
          <Button type="button" variant="outline" onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" />
            {tm.emails.add}
          </Button>
        </div>
      )}
      <Reveal open={!!message}>{message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}</Reveal>
      <AddEmailDialog open={adding} onOpenChange={setAdding} onAdded={() => void refresh()} />
      <AlertDialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tm.emails.removeTitle}</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {removing ? tm.emails.removeBody(removing.email) : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tm.emails.cancel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void remove()}>
              {tm.emails.remove}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  )
}

// Adding an address: it is sent a message, and shows in the list as waiting until the link in it is followed. Mounted only while open, so it starts empty.
function AddEmailDialog(props: { open: boolean; onOpenChange: (open: boolean) => void; onAdded: () => void }) {
  return props.open ? <AddEmailInner {...props} /> : null
}

function AddEmailInner({
  open,
  onOpenChange,
  onAdded,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdded: () => void
}) {
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState('')
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const value = email.trim()
    if (busy || sent || value === '') return
    setBusy(true)
    setError('')
    try {
      await api.addEmail(value, lang)
      setSent(tm.emails.sent(value))
      onAdded()
    } catch (err) {
      setError(errorText(err))
    }
    setBusy(false)
  }
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={tm.emails.addTitle}
      description={tm.emails.addHelp}
      footer={
        sent ? (
          <Button type="button" onClick={() => onOpenChange(false)}>
            {tm.emails.done}
          </Button>
        ) : (
          <>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              {tm.emails.cancel}
            </Button>
            <Button type="submit" form="add-email-form" busy={busy && tm.emails.sending} disabled={email.trim() === ''}>
              {tm.emails.send}
            </Button>
          </>
        )
      }
    >
      <form id="add-email-form" className="flex flex-col gap-4 py-1" onSubmit={(e) => void submit(e)} noValidate>
        <Field
          label={tm.emails.address}
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          autoFocus
          maxLength={254}
          disabled={sent !== ''}
        />
        <Reveal open={!!error}>
          <FormMessage>{error}</FormMessage>
        </Reveal>
        <Reveal open={!!sent}>
          <FormMessage tone="info">{sent}</FormMessage>
        </Reveal>
      </form>
    </ResponsiveDialog>
  )
}
