import { useState } from 'react'
import { MailCheck } from 'lucide-react'
import { api, ApiError } from '@/api/client'
import { useAccount, useAuthProviders, useSession } from '@/api/hooks'
import type { AccountInfo } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import { SettingsBlock, SettingsLine, SettingsSection } from './SettingsParts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { EditProfileDialog, PendingEmail } from '@/components/people/ProfileDialogs'
import { lang, t } from '@/i18n'
import { languageName } from '@/i18n/languages'
import { tg } from '@/i18n/groups'
import { tp } from '@/i18n/people'
import { tm } from '@/i18n/mail'
import { useFeature } from '@/lib/features'
import { isOn } from '@/lib/known'
import { AccountDataSection } from './AccountDataSection'
import { DeleteAccountSection } from './DeleteAccountSection'
import { EmailsSection } from './EmailsSection'
import { PictureActions } from './PictureSection'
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
  const multiple = isOn(useFeature('accounts.multipleEmails'))
  return (
    <>
      <Profile account={account} multiple={multiple} />
      {multiple && <EmailsSection account={account} />}
      <SettingsBlock>
        <MyGroups account={account} />
        <AccountDataSection />
        {/* Last on the page: deleting the account (docs/api.md, "Deleting your own account"). */}
        <DeleteAccountSection username={account.user.username} />
      </SettingsBlock>
    </>
  )
}

type Membership = NonNullable<AccountInfo['groups']>[number]

// The groups the person is in: how many, and a dialog with all of them.
function MyGroups({ account }: { account: AccountInfo }) {
  const groups = account.groups ?? []
  const [all, setAll] = useState(false)
  return (
    <>
      <SettingsLine
        title={tg.account.title}
        headingId="my-groups-heading"
        value={groups.length === 0 ? tg.account.none : groups.length}
        onPress={groups.length === 0 ? undefined : () => setAll(true)}
        buttonProps={{ 'data-slot': 'my-groups' }}
      />
      <AllGroups groups={groups} open={all} onOpenChange={setAll} />
    </>
  )
}

// Every group the person is in, with a search from ten on. The list scrolls inside the dialog.
function AllGroups({
  groups,
  open,
  onOpenChange,
}: {
  groups: Membership[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [text, setText] = useState('')
  const q = text.trim().toLocaleLowerCase()
  const found = q ? groups.filter((g) => g.name.toLocaleLowerCase().includes(q)) : groups
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={tg.account.title}
      footer={
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          {t.common.close}
        </Button>
      }
    >
      <div className="flex min-w-0 flex-col gap-2 py-1" data-slot="all-groups">
        {groups.length >= 10 && (
          <Input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={tg.account.search}
            aria-label={tg.account.search}
            autoComplete="off"
          />
        )}
        {found.length === 0 && <p className="text-sm text-muted-foreground">{tg.account.noMatch}</p>}
        <ul>
          {found.map((g) => (
            <li key={g.id} className="flex min-w-0 items-center gap-2 py-2 text-sm">
              <span className="min-w-0 flex-1 truncate" title={g.name}>
                {g.name}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {tg.account.source[g.source]}
                {g.admin && ` · ${tg.admin.adminBadge}`}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </ResponsiveDialog>
  )
}

// What is set: the avatar, name, username, email and language. Pressing a value opens the dialog that edits name,
// username, email (the new address is verified) and language; the avatar is changed by pressing it. The password is in
// Security only.
function Profile({ account, multiple }: { account: AccountInfo; multiple: boolean }) {
  const [editing, setEditing] = useState(false)
  const user = account.user
  const language = languageName(lang)
  const edit = () => setEditing(true)
  const providers = useAuthProviders(true)
  const mailOn = providers.data?.forgot === true
  // Whether it counts is said of the one address; with several, their list says it of each.
  const one = !multiple && !!user.email
  const undeliverable = one && !!account.emails?.find((e) => e.primary)?.undeliverable
  const verification = useVerification(user)
  return (
    <SettingsSection title={t.settings.profile} id="profile-heading">
      <PictureActions user={user} />
      <SettingsBlock data-slot="profile-values">
        <SettingsLine title={tp.profile.name} value={user.name} onPress={edit} />
        <SettingsLine title={tp.profile.username} value={user.username} onPress={edit} />
        <SettingsLine
          title={tp.profile.email}
          // What a verified address is for; without mail there is no resetting a password.
          help={one && mailOn ? tm.account.help : undefined}
          value={
            <>
              <span className="block break-all">{user.email || tp.profile.noEmail}</span>
              {one && user.emailVerified && !undeliverable && (
                <span className="block text-xs" data-slot="email-verification">
                  {tm.account.verified}
                </span>
              )}
            </>
          }
          onPress={edit}
          below={
            <>
              {one && (!user.emailVerified || undeliverable) && (
                <EmailVerification user={user} undeliverable={undeliverable} mailOn={mailOn} {...verification} />
              )}
              {one && user.emailVerified && !undeliverable && verification.message && (
                <div className="px-3 pb-2">
                  <FormMessage tone={verification.message.tone}>{verification.message.text}</FormMessage>
                </div>
              )}
              <Reveal open={!!account.emailPending}>
                <div className="px-3 pb-2">
                  {account.emailPending && <PendingEmail user={user} pending={account.emailPending} />}
                </div>
              </Reveal>
            </>
          }
        />
        <SettingsLine title={tp.profile.language} value={language} onPress={edit} />
      </SettingsBlock>
      <EditProfileDialog user={user} open={editing} onOpenChange={setEditing} />
    </SettingsSection>
  )
}

// Asking for the link that makes the address count.
function useVerification(user: AccountInfo['user']) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'error' | 'info'; text: string } | null>(null)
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
              ? tm.account.rateLimited
              : tm.account.failed,
      })
    }
    setBusy(false)
  }
  return { busy, message, ask }
}

// An address that does not count, or gets nothing: said under its row, without a press, with a way to ask for the link
// (when the server can send mail).
function EmailVerification({
  user,
  undeliverable,
  mailOn,
  busy,
  message,
  ask,
}: { user: AccountInfo['user']; undeliverable: boolean; mailOn: boolean } & ReturnType<typeof useVerification>) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 px-3 pb-2" data-slot="email-verification">
      <Badge variant="outline">{user.emailVerified ? tm.account.verified : tm.account.unverified}</Badge>
      {undeliverable && <Badge variant="outline">{tm.emails.undeliverable}</Badge>}
      {!user.emailVerified && mailOn && (
        <Button type="button" size="sm" variant="outline" busy={busy && tm.account.sending} onClick={() => void ask()}>
          <MailCheck aria-hidden="true" />
          {tm.account.verify}
        </Button>
      )}
      <Reveal open={undeliverable} className="basis-full">
        <p className="text-xs text-muted-foreground">{tm.emails.undeliverableHelpOne}</p>
      </Reveal>
      <Reveal open={!!message} className="basis-full">
        {message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}
      </Reveal>
    </div>
  )
}
