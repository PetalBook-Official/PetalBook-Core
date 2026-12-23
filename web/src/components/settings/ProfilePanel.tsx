import { useState } from 'react'
import { MailCheck, Pencil } from 'lucide-react'
import { api, ApiError } from '@/api/client'
import { useAccount, useAuthProviders, useSession } from '@/api/hooks'
import type { AccountInfo } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { SettingsSection } from './SettingsParts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EditProfileDialog, PendingEmail } from '@/components/people/ProfileDialogs'
import { lang, t } from '@/i18n'
import { languageName } from '@/i18n/languages'
import { tg } from '@/i18n/groups'
import { tp } from '@/i18n/people'
import { tm } from '@/i18n/mail'
import { useFeature } from '@/lib/features'
import { AccountDataSection } from './AccountDataSection'
import { DeleteAccountSection } from './DeleteAccountSection'
import { EmailsSection } from './EmailsSection'
import { PictureActions } from './PictureSection'
import { CARD_EDGE, VALUE_COLUMNS } from '@/lib/density'
import { SECTION_STACK } from '@/lib/density'
import { Reveal } from '@/components/ui/motion'

// Profile: name and email (accounts mode only). The password and the linked
// sign-ins are on the Security panel.
export function ProfilePanel() {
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
  // More than one address: the list of them replaces the line about the one address.
  const multiple = useFeature('accounts.multipleEmails') === true
  return (
    <>
      <Profile account={account} multiple={multiple} />
      {multiple && <EmailsSection account={account} />}
      <MyGroups account={account} />
      <AccountDataSection />
      {/* Last on the page: deleting the account (docs/api.md, "Deleting your own account"). */}
      <DeleteAccountSection username={account.user.username} />
    </>
  )
}

// The groups the person is in: names only, as everyone may see them.
function MyGroups({ account }: { account: AccountInfo }) {
  const groups = account.groups ?? []
  return (
    <SettingsSection title={tg.account.title} id="my-groups-heading" description={tg.account.help}>
      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tg.account.none}</p>
      ) : (
        <ul className="flex flex-wrap gap-2" data-slot="my-groups">
          {groups.map((g) => (
            <li key={g.id}>
              <Badge
                variant={g.source === 'synced' ? 'secondary' : 'outline'}
                title={g.admin ? tg.account.adminOf : undefined}
              >
                {g.name} · {tg.account.source[g.source]}
                {g.admin && ` · ${tg.admin.adminBadge}`}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </SettingsSection>
  )
}

// The values, read-only: the avatar, name, username, email and language. One button edits name, username, email (the
// new address is verified) and language in a dialog; the avatar is changed by pressing it; the password is in Security.
function Profile({ account, multiple }: { account: AccountInfo; multiple: boolean }) {
  const [editing, setEditing] = useState(false)
  const user = account.user
  const language = languageName(lang)
  return (
    <SettingsSection title={t.settings.profile} id="profile-heading">
      <PictureActions user={user}>
        <div className="min-w-0 flex-1">
          <div className="truncate text-base font-medium">{user.name}</div>
          <div className="truncate text-sm text-muted-foreground">{user.username}</div>
        </div>
        <Button type="button" onClick={() => setEditing(true)}>
          <Pencil aria-hidden="true" />
          {tp.profile.editProfile}
        </Button>
      </PictureActions>
      <dl
        className={`grid gap-3 rounded-lg border p-3 text-sm @xl:grid-cols-[8rem_1fr] ${VALUE_COLUMNS} ${CARD_EDGE}`}
        data-slot="profile-values"
      >
        <dt className="text-muted-foreground">{tp.profile.name}</dt>
        <dd className="min-w-0 break-words">{user.name}</dd>
        <dt className="text-muted-foreground">{tp.profile.username}</dt>
        <dd className="min-w-0 break-words">{user.username}</dd>
        <dt className="text-muted-foreground">{tp.profile.email}</dt>
        <dd className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="break-all">{user.email || tp.profile.noEmail}</span>
          <Reveal open={!!account.emailPending} className="basis-full">
            {account.emailPending && <PendingEmail user={user} pending={account.emailPending} />}
          </Reveal>
        </dd>
        <dt className="text-muted-foreground">{tp.profile.language}</dt>
        <dd>{language}</dd>
        <dt className="text-muted-foreground">{tp.profile.password}</dt>
        <dd className="text-xs text-muted-foreground">{tp.profile.passwordNote}</dd>
      </dl>
      {user.email && !multiple && <EmailVerification user={user} />}
      <EditProfileDialog user={user} open={editing} onOpenChange={setEditing} />
    </SettingsSection>
  )
}

// Whether the address counts, and a way to ask for the link that makes it count (when the server can send mail).
function EmailVerification({ user }: { user: AccountInfo['user'] }) {
  const providers = useAuthProviders(true)
  const mailOn = providers.data?.forgot === true
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null)
  if (!user.email)
    return (
      <p className="text-sm text-muted-foreground">
        {tm.account.title}: {tm.account.none}
      </p>
    )
  const ask = async () => {
    setBusy(true)
    setMessage(null)
    try {
      await api.requestEmailVerify(lang)
      setMessage({ tone: 'info', text: tm.account.sent(user.email) })
    } catch (err) {
      const code = err instanceof ApiError ? err.code : ''
      setMessage({
        tone: 'error',
        text:
          code === 'mail_not_configured'
            ? tm.account.notConfigured
            : code === 'rate_limited' && err instanceof ApiError
              ? tm.account.rateLimited(t.auth.wait(err.retryAfter ?? 60))
              : tm.account.failed,
      })
    }
    setBusy(false)
  }
  return (
    <div className="flex flex-col gap-2 text-sm" data-slot="email-verification">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{tm.account.title}</span>
        <span className="break-all text-muted-foreground">{user.email}</span>
        <Badge variant={user.emailVerified ? 'secondary' : 'outline'}>
          {user.emailVerified ? tm.account.verified : tm.account.unverified}
        </Badge>
        {!user.emailVerified && mailOn && (
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void ask()}>
            <MailCheck aria-hidden="true" />
            {busy ? tm.account.sending : tm.account.verify}
          </Button>
        )}
      </div>
      <Reveal open={!user.emailVerified}>
        <p className="text-xs text-muted-foreground">{tm.account.help}</p>
      </Reveal>
      <Reveal open={!!message}>{message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}</Reveal>
    </div>
  )
}
