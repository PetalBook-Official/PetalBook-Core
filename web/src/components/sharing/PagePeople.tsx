// The people a page is shared with by name, and the addresses that were invited, in its Share dialog: the list with
// what each of them may do, and the step that adds some (docs/api.md, "People added by name").

import { useState } from 'react'
import { ChevronDown, Mail, MailX, Send, UserMinus, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from 'cn'
import { ApiError } from '@/api/client'
import { useAddPagePeople, useChangePagePerson, useFindPagePeople, type PersonChange } from '@/api/pageSharing'
import type { PageLevel, PageSharing, PersonToAdd } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { Spinner } from '@/components/common'
import { Avatar } from '@/components/people/Avatar'
import { PickList, type Found, type Pick } from '@/components/people/PickBody'
import { Button } from '@/components/ui/button'
import { DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Reveal } from '@/components/ui/motion'
import { failureText } from '@/lib/failure'
import { addressesIn } from '@/lib/addresses'
import { useDebounced } from '@/lib/useDebounced'
import { useLastingNotice, type Notice } from '@/lib/useNotice'
import { t } from '@/i18n'
import { tp } from '@/i18n/people'
import { tps } from '@/i18n/pageSharing'
import { tsh } from '@/i18n/sharing'
import { LEVELS } from './general'
import { ChoiceMenu } from './GeneralSelect'
import { LongList, Names, type ListView } from './People'

const words = tps.people
const RANK: readonly PageLevel[] = ['read', 'edit']

// Someone who is about to lose what they have.
export interface Leaving {
  kind: 'person' | 'invited'
  id: string
  name: string
}

export function PagePeople({
  space,
  page,
  data: v,
  notice,
  view,
  onRemove,
}: {
  space: string
  page: string
  data: PageSharing
  notice: Notice
  view: ListView
  onRemove: (x: Leaving) => void
}) {
  const change = useChangePagePerson(space, page)
  const [busy, setBusy] = useState<string | null>(null)
  const org = v.organization?.name ?? ''
  const run = async (c: PersonChange, done: string) => {
    notice.say('')
    setBusy(c.id)
    try {
      await change.mutateAsync(c)
      toast.success(done)
    } catch (e) {
      const soon = 'resend' in c && e instanceof ApiError && e.code === 'rate_limited'
      notice.say(soon ? words.resendLater : t.fmt.labeled(words.changeFailed, failureText(e)))
    } finally {
      setBusy(null)
    }
  }
  const bySite = v.reason?.by !== 'tenant'
  const refused = (outside: boolean) => (level: PageLevel, now: PageLevel) => {
    if (RANK.indexOf(level) <= RANK.indexOf(now)) return undefined
    if (v.narrowOnly) return tsh.narrowOnlyShort
    if ((outside ? v.adding.outside : v.adding.access).includes(level)) return undefined
    return bySite ? tsh.notAllowedBySite : tsh.notAllowedByOrganization
  }
  const may = v.can.people || v.narrowOnly
  const rows = [
    ...v.invited.map((x) => ({
      key: x.id,
      words: [x.email],
      node: (
        <>
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
            <Mail aria-hidden="true" className="size-4 text-muted-foreground" />
          </span>
          <Names name={x.email} under={x.state === 'ended' ? words.ended : words.waiting} />
          <AccessMenu
            id={x.id}
            name={x.email}
            level={x.access}
            busy={busy === x.id}
            fixed={!may}
            why={refused(true)}
            onChange={(set) => void run({ kind: 'invited', id: x.id, set }, words.changed)}
            onResend={
              x.resend !== null && v.adding.mail && !v.narrowOnly
                ? () => void run({ kind: 'invited', id: x.id, resend: true }, words.resent)
                : undefined
            }
            removal={words.withdraw}
            removalIcon={MailX}
            onRemove={() => void run({ kind: 'invited', id: x.id, remove: true }, words.withdrawn)}
          />
        </>
      ),
    })),
    ...v.people.map((x) => ({
      key: x.id,
      words: [x.name, x.username, x.email ?? ''],
      node: (
        <>
          <Avatar id={x.id} name={x.name} username={x.username} />
          <Names
            name={x.name}
            under={x.email || `@${x.username}`}
            note={[
              x.outside && words.outside(org),
              x.inEffect === '' ? words.noAccess : x.inEffect !== x.access && words.onlyRead,
            ]
              .filter(Boolean)
              .join(' · ')}
          />
          <AccessMenu
            id={x.id}
            name={x.name}
            level={x.access}
            busy={busy === x.id}
            fixed={!may}
            why={refused(x.outside)}
            onChange={(set) => void run({ kind: 'person', id: x.id, set }, words.changed)}
            removal={words.removeAsk}
            removalIcon={UserMinus}
            onRemove={() => onRemove({ kind: 'person', id: x.id, name: x.name })}
          />
        </>
      ),
    })),
  ]
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Reveal open={rows.length > 0}>
        <LongList rows={rows} view={view} search={words.search} none={words.noMatch} all={words.showAll} />
      </Reveal>
      <FormNotice attempt={notice.attempt} stale={notice.stale}>
        {notice.text}
      </FormNotice>
    </div>
  )
}

function AccessMenu({
  id,
  name,
  level,
  busy,
  fixed,
  why,
  onChange,
  onResend,
  removal,
  removalIcon: RemovalIcon,
  onRemove,
}: {
  id: string
  name: string
  level: PageLevel
  busy: boolean
  // Said, not changed.
  fixed: boolean
  why: (to: PageLevel, now: PageLevel) => string | undefined
  onChange: (to: PageLevel) => void
  onResend?: () => void
  removal: string
  removalIcon: LucideIcon
  onRemove: () => void
}) {
  const [open, setOpen] = useState(false)
  const now = LEVELS[level].name
  if (fixed) return <span className="shrink-0 text-sm text-muted-foreground">{now}</span>
  return (
    <DropdownMenu open={open && !busy} onOpenChange={(o) => setOpen(o && !busy)}>
      <DropdownMenuTrigger
        data-return={id}
        aria-label={t.fmt.labeled(words.accessOf(name), now)}
        aria-busy={busy || undefined}
        className="-mr-2 flex min-h-8 max-w-[45%] shrink-0 touch-hit-y items-center gap-1 rounded-md px-2 text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:bg-muted"
      >
        <span key={now} className="pb-fade min-w-0 truncate">
          {now}
        </span>
        {busy ? (
          <Spinner className="size-4 shrink-0" />
        ) : (
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto max-w-[min(18rem,var(--available-width))] min-w-40">
        <DropdownMenuRadioGroup value={level} onValueChange={(v: PageLevel) => v !== level && onChange(v)}>
          {RANK.map((x) => {
            const no = why(x, level)
            const Icon = LEVELS[x].icon
            return (
              <DropdownMenuRadioItem
                key={x}
                value={x}
                closeOnClick
                disabled={no !== undefined}
                className="min-h-8 gap-2 data-disabled:opacity-100"
              >
                <Icon aria-hidden="true" className={cn('text-muted-foreground', no !== undefined && 'opacity-50')} />
                <span className="min-w-0 flex-1 break-words">
                  <span className={no === undefined ? '' : 'opacity-50'}>{LEVELS[x].name}</span>
                  {no && <span className="block text-xs text-muted-foreground">{no}</span>}
                </span>
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        {onResend && (
          <DropdownMenuItem className="min-h-8 gap-2" onClick={onResend}>
            <Send aria-hidden="true" className="text-muted-foreground" />
            {words.resend}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem variant="destructive" className="min-h-8 gap-2" onClick={onRemove}>
          <RemovalIcon aria-hidden="true" />
          {removal}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const MAIL = 'mail:'
const MOST = 20
// How long the typing rests before it is looked for. A username is looked for whole, and each time counts.
const REST = 250
const REST_NAME = 800

// Someone to choose: a person who was found, or an address (its id begins with MAIL).
export interface Candidate extends Pick {
  outside: boolean
}

const addressCandidate = (a: string): Candidate => ({
  id: MAIL + a.toLowerCase(),
  key: a,
  label: a,
  sub: words.inviteAbout,
  outside: true,
})

function useCandidates(space: string, page: string, typed: string, v: PageSharing): Found & { items: Candidate[] } {
  const rested = useDebounced(typed.trim(), typed.trim().startsWith('@') ? REST_NAME : REST)
  const addresses = addressesIn(rested)
  const several = addresses.length > 1
  const enough = rested.length >= (rested.startsWith('@') ? 3 : 2)
  const find = useFindPagePeople(space, page, enough && !several ? rested.slice(0, 100) : '')
  const people = (enough && !several ? (find.data?.people ?? []) : []).map((p) => ({
    id: p.id,
    key: p.username,
    label: p.name,
    sub: [p.email || `@${p.username}`, p.outside && words.outside(v.organization?.name ?? '')]
      .filter(Boolean)
      .join(' · '),
    outside: p.outside,
    mail: p.email.toLowerCase(),
  }))
  const invited = v.adding.outside.length
    ? addresses.filter((a) => !people.some((p) => p.mail === a.toLowerCase())).map(addressCandidate)
    : []
  const items = [...people, ...invited]
  const pending = enough && !several && find.isFetching && items.length === 0
  return { items, enough, pending, error: enough && !several && find.isError && items.length === 0 }
}

export function AddPagePeople({
  space,
  page,
  data: v,
  first,
  onBack,
}: {
  space: string
  page: string
  data: PageSharing
  // Chosen from the start.
  first: Candidate | null
  onBack: () => void
}) {
  const [q, setQ] = useState('')
  const [selected, setSelected] = useState<Map<string, Pick>>(() => new Map(first ? [[first.id, first]] : []))
  const [chosen, setLevel] = useState<PageLevel>('read')
  const found = useCandidates(space, page, q, v)
  const add = useAddPagePeople(space, page)
  const notice = useLastingNotice()
  const picked = [...selected.values()] as Candidate[]
  const { adding } = v
  const outside = picked.filter((x) => x.outside)
  const invited = picked.some((x) => x.id.startsWith(MAIL))
  const allowed = RANK.filter(
    (x) =>
      (outside.length === picked.length || adding.access.includes(x)) &&
      (!outside.length || adding.outside.includes(x)),
  )
  const level = allowed.includes(chosen) ? chosen : 'read'
  const org = v.organization?.name ?? ''
  const tooMany = picked.length > MOST
  const submit = async () => {
    notice.hold()
    const people = picked.map((x): PersonToAdd => (x.id.startsWith(MAIL) ? { email: x.key } : { id: x.id }))
    try {
      await add.mutateAsync({ people, access: level })
      toast.success(words.added(people.length))
      onBack()
    } catch (e) {
      notice.say(refusal(e, picked))
    }
  }
  const notes = [
    org && outside.length > 0
      ? outside.length === 1
        ? words.outsideNote(outside[0].label, org)
        : words.outsideMany(outside.length, org)
      : '',
    invited ? (adding.mail ? words.mailed : words.notMailed) : '',
    invited && !adding.registration ? words.noAccounts : '',
    tooMany ? words.max(MOST) : '',
  ].filter(Boolean)
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="pr-8 leading-snug break-words">{words.addTitle}</DialogTitle>
      </DialogHeader>
      <PickList
        label={words.find}
        help={org ? words.findHelp : words.findHelpNoOrg}
        start={tp.minChars}
        none={adding.outside.length ? words.noneFound : words.noOutside}
        failed={words.findFailed}
        q={q}
        setQ={setQ}
        found={found}
        selected={selected}
        setSelected={setSelected}
        fromAddress={v.adding.outside.length ? addressCandidate : undefined}
        excluded={new Set([...v.people.map((p) => p.id), ...v.invited.map((x) => MAIL + x.email.toLowerCase())])}
      />
      <Reveal open={picked.length > 0}>
        <div className="grid min-w-0 gap-2">
          <span className="text-sm font-medium">{words.access}</span>
          <div className="w-full max-w-56">
            <ChoiceMenu
              slot="people-access"
              label={words.access}
              value={level}
              choices={RANK.map((x) => ({
                value: x,
                icon: LEVELS[x].icon,
                name: LEVELS[x].name,
                why: allowed.includes(x) ? undefined : outside.length ? words.outsideNoEdit : words.restricted,
              }))}
              busy={add.isPending}
              spin={false}
              align="start"
              marked
              onChange={(x) => setLevel(x as PageLevel)}
            />
          </div>
          <Reveal open={notes.length > 0}>
            <div className="grid gap-1">
              {notes.map((n) => (
                <p key={n} className="text-xs break-words text-muted-foreground">
                  {n}
                </p>
              ))}
            </div>
          </Reveal>
        </div>
      </Reveal>
      <FormNotice attempt={notice.attempt} stale={notice.stale} className="max-h-24 overflow-y-auto">
        {notice.text}
      </FormNotice>
      {/* In reach however many are found and chosen. */}
      <div
        data-slot="share-dialog-footer"
        className="sticky -bottom-4 -mx-4 -mb-4 border-t bg-popover px-(--foot-side) pt-3 pb-(--foot-under) dialog-foot"
      >
        <Button type="button" variant="outline" disabled={add.isPending} onClick={onBack}>
          {tsh.back}
        </Button>
        <Button
          type="button"
          busy={add.isPending}
          disabled={picked.length === 0 || tooMany || allowed.length === 0}
          onClick={() => void submit()}
        >
          {words.share}
        </Button>
      </div>
    </div>
  )
}

function refusal(e: unknown, picked: readonly Candidate[]): string {
  const body =
    e instanceof ApiError ? (e.body as { index?: number; current?: { max?: number } } | undefined) : undefined
  const code = e instanceof ApiError ? e.code : ''
  if (code === 'user_not_found') return words.notFound(picked[body?.index ?? -1]?.label ?? '')
  if (code === 'page_people_limit' && body?.current?.max) return words.limit(body.current.max)
  if (code === 'rate_limited') return words.tooMany
  if (code === 'setting_restricted') return words.restricted
  return t.fmt.labeled(words.failed, failureText(e))
}
