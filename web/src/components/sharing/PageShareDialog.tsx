// The Share dialog of one page (docs/api.md, "Sharing one page, and links"): who has it through its space, general
// access (who else may read it), the link with its end date, the public site, and who opened the page by the link. Each
// question before more people can see the page, the list of who opened it and the question before one of them is
// blocked are second steps of the same dialog.

import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Link } from 'react-router'
import { Building2, ChevronRight, Globe, Link2, Lock } from 'lucide-react'
import { toast } from 'sonner'
import {
  useBlockOpener,
  usePageOpeners,
  usePageSharing,
  useRenewLink,
  useSetLinkEnds,
  useSetPageSharing,
} from '@/api/pageSharing'
import type { GeneralWho, PageOpener, PageSharing, PageSharingChange, SpaceInfo } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { Avatar } from '@/components/people/Avatar'
import { settingsPath } from '@/components/settings/sections'
import type { SettingsState } from '@/components/settings/useSettings'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Reveal, Rows, Steps, Swap } from '@/components/ui/motion'
import { NativeSelect } from '@/components/ui/native-select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { failureText } from '@/lib/failure'
import { can } from '@/lib/permissions'
import { settingsPreload } from '@/lib/preload'
import { usePublicOrigin } from '@/lib/publicAddress'
import { shortDate } from '@/lib/time'
import { spaceUrls } from '@/lib/urls'
import { useLastingNotice } from '@/lib/useNotice'
import { t } from '@/i18n'
import { tsh } from '@/i18n/sharing'
import { tps } from '@/i18n/pageSharing'
import type { Question } from './general'
import { ChoiceMenu, type Choice } from './GeneralSelect'
import { SpaceMembersRow } from './People'
import { Ask, Footer } from './ShareDialog'

const STEPS: readonly GeneralWho[] = ['members', 'organization', 'signedIn', 'anyone']
const rank = (w: GeneralWho) => STEPS.indexOf(w)
export const isLinkStep = (w: GeneralWho) => w === 'signedIn' || w === 'anyone'
const ICONS = { members: Lock, organization: Building2, signedIn: Link2, anyone: Globe } as const

export function PageShareDialog({
  open,
  onOpenChange,
  space,
  page,
  title,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  space: SpaceInfo
  page: string
  title: string
}) {
  const copy = useRef<HTMLButtonElement>(null)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent sheet className="sm:max-w-lg" initialFocus={copy}>
        <Body space={space} page={page} title={title} copy={copy} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

// A question that stands before a change, and the change.
interface Asked {
  question: Question
  run: () => void
  destructive?: boolean
}

function Body({
  space,
  page,
  title,
  copy,
  onClose,
}: {
  space: SpaceInfo
  page: string
  title: string
  copy: RefObject<HTMLButtonElement | null>
  onClose: () => void
}) {
  const query = usePageSharing(space.id, page)
  const set = useSetPageSharing(space.id, page)
  const setEnds = useSetLinkEnds(space.id, page)
  const renew = useRenewLink(space.id, page)
  const block = useBlockOpener(space.id, page)
  const notice = useLastingNotice()
  const [asked, setAsked] = useState<Asked | null>(null)
  const [listed, setListed] = useState(false)
  const [blocking, setBlocking] = useState<PageOpener | null>(null)
  // Back on a step the focus returns to where the next was opened from (`data-return`).
  const back = useRef('')
  const v = query.data
  const busy = set.isPending || setEnds.isPending || renew.isPending

  const attempt = async (call: () => Promise<unknown>, done: string, failed: string) => {
    notice.say('')
    try {
      await call()
      toast.success(done)
    } catch (e) {
      notice.say(t.fmt.labeled(failed, failureText(e)))
    }
  }
  const save = (change: PageSharingChange) =>
    void attempt(() => set.mutateAsync(change), change.who === 'members' ? tps.closed : tps.saved, tps.saveFailed)
  const saveEnds = (ends: string | null) => void attempt(() => setEnds.mutateAsync(ends), tps.endsSet, tps.endsFailed)
  const ask = (from: string, a: Asked) => {
    back.current = from
    notice.say('')
    setAsked(a)
  }

  const org = v?.organization?.name ?? ''
  const everyone = org ? ` ${tps.ask.everyone(org)}` : ''
  const chooseWho = (who: GeneralWho) => {
    if (!v) return
    const change: PageSharingChange = { who, access: who === 'members' ? '' : 'read' }
    if (rank(who) <= rank(v.general.who)) return save(change)
    ask('page-who', { question: stepQuestion(who, org), run: () => save(change) })
  }
  const chooseSite = (on: boolean) => {
    if (!v) return
    if (!on) return save({ who: v.general.who, access: v.general.access, site: false })
    // Turning it on from a narrower step opens the page to anyone too: both are said.
    const site = tps.ask.site
    const wider = v.general.who === 'anyone' ? '' : `${tps.ask.anyone.text}${everyone} `
    ask('page-site', {
      question: { title: site.title, text: wider + site.text, confirm: site.confirm },
      run: () => save({ who: 'anyone', access: 'read', site: true }),
    })
  }
  const chooseEnds = (ends: string | null) => {
    if (!v?.link) return
    // A link that has ended opens again with another end: more people can read the page.
    if (ended(v.link.ends))
      return ask('page-ends', {
        question: {
          title: tps.ask.revive.title,
          text:
            v.general.who === 'anyone' ? `${tps.ask.anyone.text}${everyone}` : `${tps.ask.signedIn.text}${everyone}`,
          confirm: tps.ask.revive.confirm,
        },
        run: () => saveEnds(ends),
      })
    saveEnds(ends)
  }
  const askRenew = () => {
    if (!v?.link) return
    const r = tps.ask.renew
    ask('page-renew', {
      question: { title: r.title, text: r.text(v.link.opened), confirm: r.confirm },
      destructive: true,
      run: () => void attempt(() => renew.mutateAsync(), tps.renewed, tps.renewFailed),
    })
  }
  const setBlock = (person: PageOpener, on: boolean) =>
    void attempt(
      () => block.mutateAsync({ user: person.id, block: on }),
      on ? tps.blockedNow(person.name) : tps.unblocked(person.name),
      tps.blockFailed,
    )

  const step = asked ? 'confirm' : blocking ? 'block' : listed ? 'opened' : 'main'
  return (
    <Steps step={step} depth={step === 'main' ? 0 : step === 'opened' ? 1 : 2} className="flex min-w-0 flex-col gap-4">
      {step === 'confirm' ? (
        <Ask
          key="confirm"
          question={asked!.question}
          destructive={asked!.destructive}
          onBack={() => setAsked(null)}
          onConfirm={() => {
            const a = asked!
            setAsked(null)
            a.run()
          }}
        />
      ) : step === 'block' ? (
        <Ask
          key="block"
          question={{
            title: tps.blockTitle(blocking!.name),
            text:
              v?.inEffect.who === 'anyone'
                ? [tps.blockText, tps.blockAnyone].join(tps.blockText.endsWith('。') ? '' : ' ')
                : tps.blockText,
            confirm: tps.block,
          }}
          destructive
          extra={
            v?.inEffect.who === 'anyone' && v.can.link ? (
              <Button
                type="button"
                variant="ghost"
                className="mr-auto"
                onClick={() => {
                  setBlocking(null)
                  setListed(false)
                  askRenew()
                }}
              >
                {tps.replaceLink}
              </Button>
            ) : undefined
          }
          onBack={() => setBlocking(null)}
          onConfirm={() => {
            setBlock(blocking!, true)
            setBlocking(null)
          }}
        />
      ) : step === 'opened' ? (
        <Opened
          key="opened"
          space={space.id}
          page={page}
          // An administrator who is not a member may take access away, not give it back.
          unblocks={!!v?.can.link}
          onBlock={setBlocking}
          onUnblock={(p) => setBlock(p, false)}
          onBack={() => setListed(false)}
          notice={
            <FormNotice attempt={notice.attempt} stale={notice.stale}>
              {notice.text}
            </FormNotice>
          }
        />
      ) : (
        <Main
          key="main"
          space={space}
          page={page}
          title={title}
          data={v}
          error={query.error}
          retry={() => void query.refetch()}
          busy={busy}
          copy={copy}
          back={back}
          notice={
            <FormNotice attempt={notice.attempt} stale={notice.stale}>
              {notice.text}
            </FormNotice>
          }
          onWho={chooseWho}
          onSite={chooseSite}
          onEnds={chooseEnds}
          onRenew={askRenew}
          onOpened={() => {
            back.current = 'page-opened'
            notice.say('')
            setListed(true)
          }}
          onClose={onClose}
        />
      )}
    </Steps>
  )
}

function stepQuestion(who: GeneralWho, org: string): Question {
  if (who === 'organization') {
    const q = tps.ask.organization
    return { title: q.title(org), text: q.text(org), confirm: q.confirm }
  }
  const q = who === 'anyone' ? tps.ask.anyone : tps.ask.signedIn
  return { title: q.title, text: org ? `${q.text} ${tps.ask.everyone(org)}` : q.text, confirm: q.confirm }
}

const ended = (ends: string | null) => ends !== null && Date.parse(ends) <= Date.now()

function Main({
  space,
  page,
  title,
  data: v,
  error,
  retry,
  busy,
  copy,
  back,
  notice,
  onWho,
  onSite,
  onEnds,
  onRenew,
  onOpened,
  onClose,
}: {
  space: SpaceInfo
  page: string
  title: string
  data: PageSharing | undefined
  error: Error | null
  retry: () => void
  busy: boolean
  copy: RefObject<HTMLButtonElement | null>
  back: RefObject<string>
  notice: ReactNode
  onWho: (who: GeneralWho) => void
  onSite: (on: boolean) => void
  onEnds: (ends: string | null) => void
  onRenew: () => void
  onOpened: () => void
  onClose: () => void
}) {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!back.current) return
    const from = root.current?.querySelector<HTMLElement>(`[data-return="${CSS.escape(back.current)}"]`)
    ;(from ?? copy.current)?.focus()
  }, [back, copy])
  const origin = usePublicOrigin()
  // The address to copy: the public one while the page is on the site, the link at a link step (none for who may not
  // change it), else the page's own.
  const url = !v
    ? null
    : v.site.on
      ? v.site.url
      : isLinkStep(v.general.who)
        ? v.link?.url || null
        : origin === null
          ? null
          : origin + spaceUrls(space.id).page(page)
  const manage = can(space, 'members') && !space.personal
  return (
    <div ref={root} className="flex min-w-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="line-clamp-2 pr-8 leading-snug break-words">{tsh.shareTitle(title)}</DialogTitle>
      </DialogHeader>
      <section className="grid min-w-0 gap-1" aria-labelledby="share-people-title">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <h3 id="share-people-title" className="text-sm font-medium">
            {tsh.people}
          </h3>
          {manage && (
            <Link
              to={settingsPath('members', space.id)}
              state={{ from: window.location.pathname } satisfies SettingsState}
              {...settingsPreload}
              onClick={onClose}
              className="shrink-0 rounded-sm text-sm font-medium underline underline-offset-4 touch-hit"
            >
              {tsh.manageMembers}
            </Link>
          )}
        </div>
        <SpaceMembersRow space={space} />
      </section>
      <section className="grid min-w-0 gap-2" aria-labelledby="share-general-title">
        <h3 id="share-general-title" className="text-sm font-medium">
          {tsh.general}
        </h3>
        {v ? (
          <General v={v} space={space.name} busy={busy} onWho={onWho} />
        ) : error ? (
          <ErrorState error={error} message={tps.loadFailed} onRetry={retry} />
        ) : (
          <div className="pb-late">
            <Skeleton className="h-9 w-full rounded-lg" />
            <Skeleton className="mt-2 h-3 w-2/3" />
          </div>
        )}
      </section>
      {v && (
        <>
          <Reveal open={isLinkStep(v.general.who) && !!v.link}>
            {v.link && <LinkRows v={v} busy={busy} onEnds={onEnds} onRenew={onRenew} />}
          </Reveal>
          <Reveal open={v.site.offered && (v.general.who === 'anyone' || v.site.on)}>
            <Site v={v} busy={busy} onSite={onSite} />
          </Reveal>
          <Reveal open={!!v.link && (v.can.link || v.narrowOnly)}>
            <button
              type="button"
              data-return="page-opened"
              onClick={onOpened}
              className="flex min-h-9 w-full min-w-0 touch-hit-y items-center gap-2 rounded-lg text-left text-sm outline-none transition-colors duration-fast hover:bg-muted/70 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span className="min-w-0 flex-1 break-words">
                {v.link && v.link.opened > 0 ? tps.opened(v.link.opened) : tps.openedNone}
              </span>
              <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </button>
          </Reveal>
        </>
      )}
      {notice}
      <Footer url={url} button={copy} onClose={onClose} />
    </div>
  )
}

function General({
  v,
  space,
  busy,
  onWho,
}: {
  v: PageSharing
  space: string
  busy: boolean
  onWho: (who: GeneralWho) => void
}) {
  const org = v.organization?.name ?? ''
  const now = v.general.who
  // Leaving a link step takes what choosing one does; an administrator who is not a member may narrow from every step.
  const editable = (v.can.people || v.narrowOnly) && (!isLinkStep(now) || v.can.link || v.narrowOnly)
  const bySite = v.reason?.by !== 'tenant'
  const why = (who: GeneralWho) => {
    if (!v.choices.some((c) => c.who === who)) return bySite ? tsh.notAllowedBySite : tsh.notAllowedByOrganization
    if (v.narrowOnly && rank(who) > rank(now)) return tsh.narrowOnlyShort
    if (isLinkStep(who) && !v.can.link && !v.narrowOnly) return tps.linkSteps
    return undefined
  }
  const about = (who: GeneralWho) => {
    if (who === 'members') return tps.about.members
    if (who === 'organization') return tps.about.organization(org)
    if (who === 'anyone') return tps.about.anyone
    return org ? tps.about.signedIn(org) : tps.about.signedInNoOrg
  }
  const name = (who: GeneralWho) =>
    who === 'organization' ? tps.who.organization(org) : (tps.who[who as 'members'] ?? who)
  const choices: Choice[] = STEPS.filter((w) => w !== 'organization' || v.organization).map((who) => ({
    value: who,
    icon: ICONS[who as keyof typeof ICONS],
    name: name(who),
    about: who === 'signedIn' ? tps.signedInAbout : about(who),
    why: why(who),
  }))
  const lines: string[] = []
  if (v.takenDown) lines.push(tps.takenDown)
  if (v.inEffect.who !== now && !v.takenDown) {
    const limited = bySite ? tsh.limitedBySite : tsh.limitedByOrganization
    lines.push(limited(name(v.inEffect.who)))
  }
  if (v.space.general.who !== 'members' && org) lines.push(tps.openToo(space, org))
  if (v.narrowOnly) lines.push(tps.narrowOnly)
  else if (!v.can.people) lines.push(tps.readOnly)
  if (v.reason?.note) lines.push(tsh.note(v.reason.note))
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {editable ? (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <div className="min-w-0 flex-1 basis-56">
            <ChoiceMenu
              slot="page-who"
              label={t.fmt.labeled(tsh.general, tsh.who)}
              value={now}
              choices={choices}
              busy={busy}
              spin={busy}
              align="start"
              marked
              onChange={(who) => onWho(who as GeneralWho)}
            />
          </div>
          {now !== 'members' && (
            <span data-slot="page-what" className="pb-fade shrink-0 text-sm text-muted-foreground">
              {tsh.canRead}
            </span>
          )}
        </div>
      ) : (
        <p
          data-slot="general-fixed"
          className="flex min-h-9 min-w-0 items-center gap-2 rounded-lg bg-muted/60 px-2.5 py-1.5 text-sm"
        >
          <span className="min-w-0 break-words">
            {now === 'members' ? tps.who.members : t.fmt.labeled(name(now), tsh.canRead)}
          </span>
        </p>
      )}
      <Swap on={now}>
        <span className="block text-xs break-words text-muted-foreground">{about(now)}</span>
      </Swap>
      <Reveal open={lines.length > 0}>
        <div className="grid gap-1">
          {lines.map((line) => (
            <p key={line} className="text-xs break-words text-muted-foreground">
              {line}
            </p>
          ))}
        </div>
      </Reveal>
    </div>
  )
}

// The end of the chosen day where the person is.
const endOfDay = (d: Date) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59).toISOString().replace(/\.\d{3}Z$/, 'Z')
const inDays = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return endOfDay(d)
}
const dayValue = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function LinkRows({
  v,
  busy,
  onEnds,
  onRenew,
}: {
  v: PageSharing
  busy: boolean
  onEnds: (ends: string | null) => void
  onRenew: () => void
}) {
  const ends = v.link!.ends
  const [picking, setPicking] = useState(false)
  const [day, setDay] = useState('')
  const change = v.can.link || v.narrowOnly
  const date = ends === null ? '' : shortDate(new Date(ends))
  const words = ends === null ? tps.endsNever : ended(ends) ? tps.endedOn(date) : tps.endsOn(date)
  const set = () => {
    const [y, m, d] = day.split('-').map(Number)
    if (!y || !m || !d) return
    setPicking(false)
    onEnds(endOfDay(new Date(y, m - 1, d)))
  }
  const past = day !== '' && day < dayValue(new Date())
  return (
    <section className="grid min-w-0 gap-2" aria-labelledby="share-link-title">
      <h3 id="share-link-title" className="text-sm font-medium">
        {tps.link}
      </h3>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {change ? (
          <NativeSelect
            data-return="page-ends"
            aria-label={tps.ends}
            wrapperClassName="min-w-0 flex-1 basis-48"
            className={ended(ends) ? 'text-destructive' : ''}
            disabled={busy}
            value="now"
            onChange={(e) => {
              const c = e.target.value
              setPicking(c === 'pick')
              if (c === 'never') onEnds(null)
              else if (c === '7') onEnds(inDays(7))
              else if (c === '30') onEnds(inDays(30))
            }}
          >
            <option value="now" hidden>
              {words}
            </option>
            {/* An administrator who is not a member can only bring the end forward. */}
            {v.can.link && <option value="never">{tps.endsNever}</option>}
            <option value="7">{tps.ends7}</option>
            <option value="30">{tps.ends30}</option>
            <option value="pick">{tps.endsPick}</option>
          </NativeSelect>
        ) : (
          <p className="min-w-0 flex-1 text-sm break-words">{words}</p>
        )}
        {v.can.link && (
          <Button type="button" data-return="page-renew" variant="outline" disabled={busy} onClick={onRenew}>
            {tps.renew}
          </Button>
        )}
      </div>
      <Reveal open={picking}>
        <form
          className="flex min-w-0 flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!past) set()
          }}
        >
          <Input
            type="date"
            aria-label={tps.endDate}
            aria-invalid={past || undefined}
            className="min-w-0 flex-1 basis-40"
            min={dayValue(new Date())}
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
          <Button type="submit" variant="outline" disabled={busy || !day || past}>
            {tps.set}
          </Button>
          <Reveal open={past} className="basis-full">
            <p role="alert" className="text-xs text-destructive">
              {tps.endPast}
            </p>
          </Reveal>
        </form>
      </Reveal>
    </section>
  )
}

function Site({ v, busy, onSite }: { v: PageSharing; busy: boolean; onSite: (on: boolean) => void }) {
  return (
    <div className="grid min-w-0 gap-1">
      <label className="flex min-h-9 min-w-0 items-center gap-3 text-sm">
        <span className="min-w-0 flex-1 break-words">{tps.site}</span>
        <Switch
          data-return="page-site"
          checked={v.site.on}
          disabled={busy || !(v.can.link || (v.narrowOnly && v.site.on))}
          onCheckedChange={onSite}
        />
      </label>
      <Reveal open={v.site.on}>
        <p className="text-xs break-all text-muted-foreground">
          {tps.siteAddress}{' '}
          <a href={v.site.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
            {v.site.url}
          </a>
        </p>
      </Reveal>
    </div>
  )
}

function Opened({
  space,
  page,
  unblocks,
  onBlock,
  onUnblock,
  onBack,
  notice,
}: {
  space: string
  page: string
  unblocks: boolean
  onBlock: (p: PageOpener) => void
  onUnblock: (p: PageOpener) => void
  onBack: () => void
  notice: ReactNode
}) {
  const list = usePageOpeners(space, page)
  const people = list.data?.pages.flatMap((p) => p.people) ?? []
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => back.current?.focus(), [])
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="pr-8 leading-snug break-words">{tps.openedTitle}</DialogTitle>
      </DialogHeader>
      {list.isPending ? (
        <div className="pb-late grid gap-2">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      ) : list.isError && !list.data ? (
        <ErrorState error={list.error} message={tps.openedFailed} onRetry={() => void list.refetch()} />
      ) : people.length === 0 && !list.hasNextPage ? (
        <p className="text-sm text-muted-foreground">{tps.openedEmpty}</p>
      ) : (
        <div className="max-h-[min(20rem,45dvh)] min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain">
          <Rows as="ul" className="flex flex-col gap-px">
            {people.map((p) => (
              <li key={p.id} className="flex min-h-12 min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                <Avatar id={p.id} name={p.name} username={p.username} size={32} />
                <span className="min-w-0 flex-1 basis-32">
                  <span className="block truncate text-sm/5 font-medium">{p.name}</span>
                  <span className="block truncate text-xs/4 text-muted-foreground">
                    {p.blocked && `${tps.blocked} · `}
                    {tps.openedOn(shortDate(new Date(p.at)))}
                  </span>
                </span>
                {p.blocked ? (
                  unblocks && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={tps.unblockNamed(p.name)}
                      onClick={() => onUnblock(p)}
                    >
                      {tps.unblock}
                    </Button>
                  )
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={tps.blockNamed(p.name)}
                    onClick={() => onBlock(p)}
                  >
                    {tps.block}
                  </Button>
                )}
              </li>
            ))}
          </Rows>
          {list.hasNextPage && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              busy={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              {tps.showMore}
            </Button>
          )}
        </div>
      )}
      {notice}
      <div className="flex justify-end max-sm:pb-[env(safe-area-inset-bottom)]">
        <Button ref={back} type="button" variant="outline" onClick={onBack}>
          {tps.back}
        </Button>
      </div>
    </div>
  )
}
