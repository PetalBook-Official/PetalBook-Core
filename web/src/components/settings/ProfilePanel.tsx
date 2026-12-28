import { useLayoutEffect, useRef, useState } from 'react'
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
  const multiple = isOn(useFeature('accounts.multipleEmails'))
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

// How many groups the profile itself shows, in two lines at most.
const GROUPS_SHOWN = 6

// The groups the person is in: names only, as everyone may see them. The first few stand here; with more than that
// (or more than fit) a dialog has all of them.
function MyGroups({ account }: { account: AccountInfo }) {
  const groups = account.groups ?? []
  const [all, setAll] = useState(false)
  const list = useRef<HTMLUListElement>(null)
  const [clipped, setClipped] = useState(false)
  useLayoutEffect(() => {
    const ul = list.current
    if (!ul) return
    const measure = () =>
      setClipped(
        Array.from(ul.children as HTMLCollectionOf<HTMLElement>).some(
          (li) => li.offsetTop >= ul.clientHeight && ul.clientHeight > 0,
        ),
      )
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(measure)
    watch.observe(ul)
    return () => watch.disconnect()
  }, [account.groups])
  return (
    <SettingsSection title={tg.account.title} id="my-groups-heading" description={tg.account.help}>
      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">{tg.account.none}</p>
      ) : (
        <>
          {/* Two lines of chips (20 px each, 8 apart); what would start a third is cut off whole. */}
          <ul ref={list} className="relative flex max-h-12 flex-wrap gap-2 overflow-hidden" data-slot="my-groups">
            {groups.slice(0, GROUPS_SHOWN).map((g) => (
              <li key={g.id} className="flex max-w-full min-w-0">
                <GroupChip group={g} />
              </li>
            ))}
          </ul>
          {(groups.length > GROUPS_SHOWN || clipped) && (
            <Button type="button" variant="outline" className="self-start" onClick={() => setAll(true)}>
              {tg.account.all(groups.length)}
            </Button>
          )}
        </>
      )}
      <AllGroups groups={groups} open={all} onOpenChange={setAll} />
    </SettingsSection>
  )
}

type Membership = NonNullable<AccountInfo['groups']>[number]

// A long name is cut with "…"; what follows it stays.
function GroupChip({ group: g }: { group: Membership }) {
  return (
    <Badge
      variant={g.source === 'synced' ? 'secondary' : 'outline'}
      className="max-w-full min-w-0 shrink justify-start gap-0"
      title={g.admin ? `${g.name} · ${tg.account.adminOf}` : g.name}
    >
      <span className="truncate">{g.name}</span>
      <span className="shrink-0 whitespace-pre">
        {` · ${tg.account.source[g.source]}`}
        {g.admin && ` · ${tg.admin.adminBadge}`}
      </span>
    </Badge>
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
        <ul className="divide-y divide-border/60">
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

// The values, read-only: the avatar, name, username, email and language. One button edits name, username, email (the
// new address is verified) and language in a dialog; the avatar is changed by pressing it. The password is in Security only.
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
      {/* Each value beside its name, at every width and with a mouse too; under each other only in a very narrow box. */}
      <dl
        className={`grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 rounded-lg border p-3 text-sm @max-[14rem]:grid-cols-1 @xl:grid-cols-[8rem_minmax(0,1fr)] ${VALUE_COLUMNS} ${CARD_EDGE}`}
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
      </dl>
      {user.email && !multiple && (
        <EmailVerification user={user} undeliverable={!!account.emails?.find((e) => e.primary)?.undeliverable} />
      )}
      <EditProfileDialog user={user} open={editing} onOpenChange={setEditing} />
    </SettingsSection>
  )
}

// Whether the address counts, and a way to ask for the link that makes it count (when the server can send mail).
function EmailVerification({ user, undeliverable }: { user: AccountInfo['user']; undeliverable: boolean }) {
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
              ? tm.account.rateLimited
              : tm.account.failed,
      })
    }
    setBusy(false)
  }
  return (
    <div className="flex flex-col gap-2 text-sm" data-slot="email-verification">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{tm.account.title}</span>
        <span className="break-all text-muted-foreground select-text">{user.email}</span>
        <Badge variant={user.emailVerified ? 'secondary' : 'outline'}>
          {user.emailVerified ? tm.account.verified : tm.account.unverified}
        </Badge>
        {undeliverable && <Badge variant="outline">{tm.emails.undeliverable}</Badge>}
        {!user.emailVerified && mailOn && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            busy={busy && tm.account.sending}
            onClick={() => void ask()}
          >
            <MailCheck aria-hidden="true" />
            {tm.account.verify}
          </Button>
        )}
      </div>
      <Reveal open={undeliverable}>
        <p className="text-xs text-muted-foreground">{tm.emails.undeliverableHelpOne}</p>
      </Reveal>
      <Reveal open={!user.emailVerified && mailOn}>
        <p className="text-xs text-muted-foreground">{tm.account.help}</p>
      </Reveal>
      <Reveal open={!!message}>{message && <FormMessage tone={message.tone}>{message.text}</FormMessage>}</Reveal>
    </div>
  )
}
