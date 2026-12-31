// The Share dialog of one page, in two parts. "Share a link" (docs/api.md, "Sharing one page, and links") gives the page
// itself, which the other person sees change; "Send a copy" (CopyPart) gives it as it is now. Both take the room of the
// taller, so the dialog keeps its height from one to the other. The link part: who has the page through its space, the people
// added by name, general access (who else may read or edit it), the link with its end date, the public site, and who opened the page by the link. Each
// question before more people can see the page, the list of who opened it and the question before one of them is
// blocked are second steps of the same dialog.

import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Link } from 'react-router'
import { Building2, ChevronRight, Globe, Link2, Lock } from 'lucide-react'
import { toast } from 'sonner'
import {
  useBlockOpener,
  useChangePagePerson,
  usePageOpeners,
  usePageSharing,
  useRenewLink,
  useSetLinkEnds,
  useSetPageSharing,
} from '@/api/pageSharing'
import { usePage, usePublishPage, useSession } from '@/api/hooks'
import type {
  GeneralAccess,
  GeneralWho,
  PageLevel,
  ContentRefused,
  PageOpener,
  PageSharing,
  PageSharingChange,
  SpaceInfo,
} from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { RefusedNotice } from '@/components/moderation/RefusedNotice'
import { refusalOf } from '@/components/moderation/refusal'
import { ErrorState } from '@/components/common'
import { Avatar } from '@/components/people/Avatar'
import { settingsPath } from '@/components/settings/sections'
import type { SettingsState } from '@/components/settings/useSettings'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Reveal, Rows, Steps, Swap } from '@/components/ui/motion'
import { Skeleton } from '@/components/ui/skeleton'
import { Segmented } from '@/components/ui/segmented'
import { Switch } from '@/components/ui/switch'
import { failureText } from '@/lib/failure'
import { isLinkStep, linkToCopy, linkToSend } from '@/lib/pageAddress'
import { can } from '@/lib/permissions'
import { settingsPreload } from '@/lib/preload'
import { usePublicOrigin } from '@/lib/publicAddress'
import { inLocalPlace } from '@/lib/shell'
import { viewAsId } from '@/lib/viewAs'
import { shortDate } from '@/lib/time'
import { spaceUrls } from '@/lib/urls'
import { useLastingNotice, type Notice } from '@/lib/useNotice'
import { t } from '@/i18n'
import { tsh } from '@/i18n/sharing'
import { tps } from '@/i18n/pageSharing'
import { tso } from '@/i18n/sendOut'
import { tfl } from '@/i18n/filter'
import { allows, LEVELS, widens, type Question } from './general'
import { ChoiceMenu, type Choice } from './GeneralSelect'
import { AddPagePeople, PagePeople, type Candidate, type Leaving } from './PagePeople'
import { SpaceMembersRow, useListView, type ListView } from './People'
import { CopyFiles, CopyPart, type CopyFormat, type PageCopy } from './CopyPart'
import { Ask, Footer } from './ShareDialog'
import { ScrollDown } from '@/components/ui/scroll-down'

const STEPS: readonly GeneralWho[] = ['members', 'organization', 'signedIn', 'anyone']
const LEVEL: readonly PageLevel[] = ['read', 'edit']
const rank = (w: GeneralWho) => STEPS.indexOf(w)
const ICONS = { members: Lock, organization: Building2, signedIn: Link2, anyone: Globe } as const

export function PageShareDialog({
  open,
  onOpenChange,
  space,
  page,
  title,
  copy,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  space: SpaceInfo
  page: string
  title: string
  // What a copy is made from, read as the dialog opens.
  copy: () => PageCopy
}) {
  const first = useRef<HTMLButtonElement>(null)
  // A PDF is being made from what is shown: the dialog stays until it is done.
  const [busy, setBusy] = useState(false)
  return (
    <Dialog open={open} busy={busy} onOpenChange={onOpenChange}>
      <DialogContent sheet className="sm:max-w-lg" initialFocus={first}>
        <Parts
          space={space}
          page={page}
          title={title}
          first={first}
          copy={copy}
          busy={busy}
          onBusy={setBusy}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  )
}

type Part = 'link' | 'copy'

// Mounted only while open (and while it closes): it starts on the link each time.
function Parts({
  space,
  page,
  title,
  first,
  copy,
  busy,
  onBusy,
  onClose,
}: {
  space: SpaceInfo
  page: string
  title: string
  first: RefObject<HTMLButtonElement | null>
  copy: () => PageCopy
  busy: boolean
  onBusy: (busy: boolean) => void
  onClose: () => void
}) {
  const [what] = useState(copy)
  // People and general access are an account's, not a view's as another person. Without accounts there is the page's own
  // address, or its public one; on the device alone there is none to give, and no link part.
  const mode = useSession().data?.mode
  const people = mode === 'accounts' && viewAsId() === null
  const origin = usePublicOrigin()
  const published = usePage(space.id, page).data?.public?.url
  const ownLink =
    mode === 'accounts'
      ? null
      : linkToSend(
          undefined,
          origin === null || inLocalPlace() ? null : origin + spaceUrls(space.id).page(page),
          published,
        )
  const linked = people || !!ownLink
  const [chosen, setPart] = useState<Part>('link')
  const part = linked ? chosen : 'copy'
  // What is chosen of a copy stays while the other part is looked at, and over the step for files.
  const [format, setFormat] = useState<CopyFormat>()
  const [picked, setPicked] = useState<string[]>(what.files.length === 1 ? [what.files[0]!.path] : [])
  const [files, setFiles] = useState<'' | 'open' | 'left'>('')
  // The part out of sight counts for no more room than was seen of it.
  const parts = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(0)
  const show = (next: string) => {
    const at = parts.current
    const popup = at?.closest<HTMLElement>('[data-slot="dialog-content"]')
    if (at && popup) {
      const above = at.getBoundingClientRect().top - popup.getBoundingClientRect().top + popup.scrollTop
      setRoom(popup.clientHeight - above - parseFloat(getComputedStyle(popup).paddingBottom || '0'))
      popup.scrollTop = 0
    }
    setPart(next as Part)
  }
  const hidden = (of: Part) => ({
    'data-part': of,
    inert: part !== of,
    style: part !== of && room > 0 ? { maxHeight: room, overflow: 'clip' } : undefined,
    className: `flex min-w-0 flex-col ${part === of ? 'pb-fade' : 'invisible'}`,
  })
  // Both parts under the title, or the step for files: `linkPart` is what the link part holds.
  const main = (linkPart: ReactNode) =>
    files === 'open' ? (
      <CopyFiles
        key="files"
        what={what}
        picked={picked}
        onPick={setPicked}
        onBack={() => setFiles('left')}
        onClose={onClose}
      />
    ) : (
      <div key="main" className="flex min-w-0 flex-col gap-4">
        <DialogHeader>
          <DialogTitle className="line-clamp-2 pr-8 leading-snug break-words">{tsh.shareTitle(title)}</DialogTitle>
        </DialogHeader>
        {linked && (
          <Segmented
            label={tso.ways}
            value={part}
            disabled={busy}
            onChange={show}
            options={[
              { value: 'link', label: tso.linkPart },
              { value: 'copy', label: tso.copyPart },
            ]}
          />
        )}
        {/* One cell for both: the dialog has the height of the taller. */}
        <div ref={parts} className="grid min-w-0 grid-cols-[minmax(0,1fr)] *:[grid-area:1/1]">
          <div {...hidden('copy')}>
            <CopyPart
              what={what}
              space={space}
              format={format}
              onFormat={setFormat}
              picked={picked.length}
              returned={files === 'left'}
              onFiles={() => setFiles('open')}
              busy={busy}
              onBusy={onBusy}
              onClose={onClose}
            />
          </div>
          {linked && <div {...hidden('link')}>{linkPart}</div>}
        </div>
      </div>
    )
  const fileStep = files === 'open'
  if (people)
    return (
      <Body space={space} page={page} title={title} copy={first} onClose={onClose} main={main} inFiles={fileStep} />
    )
  return (
    <Steps step={fileStep ? 'files' : 'main'} depth={fileStep ? 1 : 0} className="flex min-w-0 flex-col gap-4">
      {main(
        ownLink && <OwnLink url={ownLink.url} published={!!published} title={title} copy={first} onClose={onClose} />,
      )}
    </Steps>
  )
}

// The link of a page of a server without accounts: there is nothing to choose, only who it opens for.
function OwnLink({
  url,
  published,
  title,
  copy,
  onClose,
}: {
  url: string
  published: boolean
  title: string
  copy: RefObject<HTMLButtonElement | null>
  onClose: () => void
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4">
      <p className="text-sm text-muted-foreground">{published ? tso.reach.anyone : tso.reach.members}</p>
      <Footer url={url} title={title} button={copy} onClose={onClose} />
    </div>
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
  main,
  inFiles,
}: {
  space: SpaceInfo
  page: string
  title: string
  copy: RefObject<HTMLButtonElement | null>
  onClose: () => void
  // The first step, around what this holds of it; `inFiles` while that shows the step for files.
  main: (linkPart: ReactNode) => ReactNode
  inFiles: boolean
}) {
  const query = usePageSharing(space.id, page)
  const set = useSetPageSharing(space.id, page)
  const setEnds = useSetLinkEnds(space.id, page)
  const renew = useRenewLink(space.id, page)
  const block = useBlockOpener(space.id, page)
  const notice = useLastingNotice()
  const [asked, setAsked] = useState<Asked | null>(null)
  const [listed, setListed] = useState(false)
  const [adding, setAdding] = useState<{ first: Candidate | null } | null>(null)
  const [removing, setRemoving] = useState<Leaving | null>(null)
  const change = useChangePagePerson(space.id, page)
  const people = useLastingNotice()
  const view = useListView()
  const [blocking, setBlocking] = useState<PageOpener | null>(null)
  // Back on a step the focus returns to where the next was opened from (`data-return`).
  const back = useRef('')
  // What the filter refused of the last change: shown until the next one.
  const [refused, setRefused] = useState<ContentRefused | null>(null)
  const publish = usePublishPage()
  const v = query.data
  const busy = set.isPending || setEnds.isPending || renew.isPending

  const attempt = async (call: () => Promise<unknown>, done: string, failed: string) => {
    notice.say('')
    setRefused(null)
    try {
      await call()
      toast.success(done)
    } catch (e) {
      const why = refusalOf(e)
      if (why) setRefused(why)
      else notice.say(t.fmt.labeled(failed, failureText(e)))
    }
  }
  const checkAgain = () =>
    void attempt(() => publish.mutateAsync({ id: page, publish: true }), tfl.withheld.shown, tfl.withheld.checkFailed)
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
  const choose = (from: string, g: GeneralAccess) => {
    if (!v) return
    if (!widensPage(v.general, g)) return save(g)
    ask(from, { question: stepQuestion(g, org), run: () => save(g) })
  }
  // Another step keeps what is given, where it can.
  const chooseWho = (who: GeneralWho) => {
    if (!v) return
    const edit: GeneralAccess = { who, access: 'edit' }
    const keep = v.general.access === 'edit' && allows(v.choices, edit)
    choose('page-who', who === 'members' ? { who, access: '' } : keep ? edit : { who, access: 'read' })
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

  const remove = (x: Leaving) =>
    void change.mutateAsync({ kind: x.kind, id: x.id, remove: true }).then(
      () => toast.success(tps.people.removed(x.name)),
      (e) => people.say(t.fmt.labeled(tps.people.changeFailed, failureText(e))),
    )

  const step =
    adding && v
      ? 'add'
      : removing
        ? 'remove'
        : asked
          ? 'confirm'
          : blocking
            ? 'block'
            : listed
              ? 'opened'
              : inFiles
                ? 'files'
                : 'main'
  return (
    <Steps
      step={step}
      depth={step === 'main' ? 0 : step === 'opened' || step === 'files' ? 1 : 2}
      className="flex min-w-0 flex-col gap-4"
    >
      {step === 'add' ? (
        <AddPagePeople
          key="add"
          space={space.id}
          page={page}
          data={v!}
          first={adding!.first}
          onBack={() => setAdding(null)}
        />
      ) : step === 'remove' ? (
        <Ask
          key="remove"
          question={{
            title: tps.people.removeTitle(removing!.name),
            text: tps.people.removeText,
            confirm: tps.people.remove,
          }}
          destructive
          onBack={() => setRemoving(null)}
          onConfirm={() => {
            back.current = 'add'
            setRemoving(null)
            remove(removing!)
          }}
        />
      ) : step === 'confirm' ? (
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
          // Those who opened the page by its link stand outside the organization.
          onAdd={
            v?.can.people && !v.narrowOnly && v.adding.outside.length > 0
              ? (p) => {
                  back.current = 'add'
                  setListed(false)
                  const { id, name, username } = p
                  setAdding({ first: { id, label: name, sub: `@${username}`, key: username, outside: true } })
                }
              : undefined
          }
          named={new Set(v?.people.map((p) => p.id))}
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
        main(
          <Main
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
            people={people}
            view={view}
            refused={refused}
            checking={publish.isPending}
            // Who may make pages public may ask for another check.
            onCheck={can(space, 'manage') ? checkAgain : undefined}
            onAdd={() => {
              back.current = 'add'
              people.say('')
              setAdding({ first: null })
            }}
            onRemove={(x) => {
              back.current = x.id
              setRemoving(x)
            }}
            onWho={chooseWho}
            onWhat={(access) => v && choose('page-what', { who: v.general.who, access })}
            onSite={chooseSite}
            onEnds={chooseEnds}
            onRenew={askRenew}
            onOpened={() => {
              back.current = 'page-opened'
              notice.say('')
              setListed(true)
            }}
            onClose={onClose}
          />,
        )
      )}
    </Steps>
  )
}

const widensPage = (from: GeneralAccess, to: GeneralAccess) =>
  rank(to.who) > rank(from.who) || (to.who !== 'members' && widens({ ...from, who: to.who }, to))

function stepQuestion({ who, access }: GeneralAccess, org: string): Question {
  if (access === 'edit') {
    if (who === 'organization') {
      const q = tps.ask.organizationEdit
      return { title: q.title(org), text: q.text(org), confirm: tps.ask.allow }
    }
    const q = tps.ask.signedInEdit
    return { title: q.title, text: org ? `${q.text} ${tps.ask.everyoneEdit(org)}` : q.text, confirm: tps.ask.allow }
  }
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
  people,
  view,
  refused,
  checking,
  onCheck,
  onAdd,
  onRemove,
  onWho,
  onWhat,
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
  // Of the list of people.
  people: Notice
  view: ListView
  refused: ContentRefused | null
  checking: boolean
  onCheck?: () => void
  onAdd: () => void
  onRemove: (x: Leaving) => void
  onWho: (who: GeneralWho) => void
  onWhat: (access: PageLevel) => void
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
  const own = origin === null ? null : origin + spaceUrls(space.id).page(page)
  // Without a connection the sharing is not read: the page's own address can still be copied.
  const url = v ? linkToCopy(v, own) : error ? own : null
  // A link past its end opens nothing: it is neither copied nor sent, beside the end date in red.
  const over = url !== null && url === v?.link?.url && ended(v.link.ends)
  const manage = can(space, 'members') && !space.personal
  return (
    <div ref={root} className="flex min-w-0 flex-1 flex-col gap-4">
      {/* As in the dialog of a space: it looks like the field it opens, which is on a step of its own. */}
      <Reveal open={!!v && v.can.people && !v.narrowOnly && v.adding.access.length + v.adding.outside.length > 0}>
        <button
          type="button"
          data-return="add"
          onClick={onAdd}
          className="min-h-9 touch-hit-y w-full min-w-0 cursor-text rounded-lg border border-input bg-background px-2.5 py-1.5 text-left text-sm text-muted-foreground outline-none transition-colors hover:bg-muted/50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:text-base dark:bg-input/30"
        >
          {tps.people.find}
        </button>
      </Reveal>
      <section className="grid min-w-0 gap-1" aria-labelledby="share-people-title">
        <h3 id="share-people-title" className="text-sm font-medium">
          {tsh.people}
        </h3>
        <SpaceMembersRow
          space={space}
          end={
            manage && (
              <Link
                to={settingsPath('members', space.id)}
                state={{ from: window.location.pathname } satisfies SettingsState}
                {...settingsPreload}
                onClick={onClose}
                className="shrink-0 rounded-sm text-sm font-medium underline underline-offset-4 touch-hit"
              >
                {tsh.manageMembers}
              </Link>
            )
          }
        />
        {v && <PagePeople space={space.id} page={page} data={v} notice={people} view={view} onRemove={onRemove} />}
      </section>
      <section className="grid min-w-0 gap-2" aria-labelledby="share-general-title">
        <h3 id="share-general-title" className="text-sm font-medium">
          {tsh.general}
        </h3>
        {v ? (
          <General v={v} space={space.name} busy={busy} onWho={onWho} onWhat={onWhat} />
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
            <Site v={v} busy={busy || checking} onSite={onSite} onCheck={onCheck} />
          </Reveal>
          {/* A refusal puts the sharing back to what it was, which may hide the row of the site: it stands apart. */}
          <Reveal open={!!refused}>{refused && <RefusedNotice refused={refused} />}</Reveal>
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
      <Footer url={url} title={title} off={over} button={copy} onClose={onClose} />
    </div>
  )
}

function General({
  v,
  space,
  busy,
  onWho,
  onWhat,
}: {
  v: PageSharing
  space: string
  busy: boolean
  onWho: (who: GeneralWho) => void
  onWhat: (access: PageLevel) => void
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
    if (who === 'anyone') return tps.about.anyone
    const say = v.general.access === 'edit' && who === now ? tps.aboutEdit : tps.about
    if (who === 'organization') return say.organization(org)
    return org ? say.signedIn(org) : say.signedInNoOrg
  }
  const name = (who: GeneralWho) =>
    who === 'organization' ? tps.who.organization(org) : (tps.who[who as 'members'] ?? who)
  const what: Choice[] = LEVEL.map((access) => ({
    value: access,
    ...LEVELS[access],
    about: undefined,
    why:
      access === v.general.access || !widensPage(v.general, { who: now, access })
        ? undefined
        : !allows(v.choices, { who: now, access })
          ? bySite
            ? tsh.notAllowedBySite
            : tsh.notAllowedByOrganization
          : v.narrowOnly
            ? tsh.narrowOnlyShort
            : undefined,
  }))
  const levelName = v.general.access === 'edit' ? tsh.canEdit : tsh.canRead
  // Which of the two was used last: it shows that the change is on its way.
  const [used, setUsed] = useState<'who' | 'what'>('who')
  const choices: Choice[] = STEPS.filter((w) => w !== 'organization' || v.organization).map((who) => ({
    value: who,
    icon: ICONS[who as keyof typeof ICONS],
    name: name(who),
    about: who === 'signedIn' ? tps.signedInAbout : about(who),
    why: why(who),
  }))
  const lines: string[] = []
  if (v.takenDown) lines.push(tps.takenDown)
  const less = v.inEffect.who === now && v.inEffect.access !== v.general.access
  if ((v.inEffect.who !== now || less) && !v.takenDown) {
    const limited = bySite ? tsh.limitedBySite : tsh.limitedByOrganization
    lines.push(limited(less ? tsh.canRead : name(v.inEffect.who)))
  }
  if (v.space.general.who !== 'members' && org) lines.push(tps.openToo(space, org))
  if (v.narrowOnly) lines.push(tps.narrowOnly)
  else if (!v.can.people) lines.push(tps.readOnly)
  if (v.reason?.note) lines.push(tsh.note(v.reason.note))
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {editable ? (
        // As for a space: the second takes its room from the first, beside it, or below it on a phone.
        <div
          className={`grid min-w-0 transition-[grid-template-columns] duration-base ease-move motion-reduce:transition-none ${now === 'members' ? 'sm:grid-cols-[minmax(0,1fr)_0rem]' : 'sm:grid-cols-[minmax(0,1fr)_9rem]'}`}
        >
          <ChoiceMenu
            slot="page-who"
            label={t.fmt.labeled(tsh.general, tsh.who)}
            value={now}
            choices={choices}
            busy={busy}
            spin={busy && used === 'who'}
            align="start"
            marked
            onChange={(who) => {
              setUsed('who')
              onWho(who as GeneralWho)
            }}
          />
          <Reveal open={now !== 'members'} className="max-sm:pt-2 sm:pl-2">
            {now === 'anyone' ? (
              <span
                data-slot="page-what"
                className="pb-fade flex min-h-9 items-center px-2.5 text-sm text-muted-foreground max-sm:min-h-0 max-sm:px-0"
              >
                {tsh.canRead}
              </span>
            ) : (
              <ChoiceMenu
                slot="page-what"
                label={t.fmt.labeled(tsh.general, tsh.what)}
                value={v.general.access || 'read'}
                choices={what}
                busy={busy}
                spin={busy && used === 'what'}
                align="end"
                onChange={(access) => {
                  setUsed('what')
                  onWhat(access as PageLevel)
                }}
              />
            )}
          </Reveal>
        </div>
      ) : (
        <p
          data-slot="general-fixed"
          className="flex min-h-9 min-w-0 items-center gap-2 rounded-lg bg-muted/60 px-2.5 py-1.5 text-sm"
        >
          <span className="min-w-0 break-words">
            {now === 'members' ? tps.who.members : t.fmt.labeled(name(now), levelName)}
          </span>
        </p>
      )}
      <Swap on={`${now} ${v.general.access}`}>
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
  // The date typed was the last change asked for: its button shows the wait.
  const [byDate, setByDate] = useState(false)
  const set = () => {
    setByDate(true)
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
          <div className="min-w-0 flex-1 basis-48">
            <ChoiceMenu
              slot="page-ends"
              label={tps.ends}
              value={ends === null ? 'never' : ''}
              text={words}
              textClass={ended(ends) ? 'text-destructive' : ''}
              choices={[
                // An administrator who is not a member can only bring the end forward.
                ...(v.can.link ? [{ value: 'never', name: tps.endsNever }] : []),
                { value: '7', name: tps.ends7 },
                { value: '30', name: tps.ends30 },
                { value: 'pick', name: tps.endsPick },
              ]}
              busy={busy}
              spin={false}
              align="start"
              onChange={(c) => {
                setPicking(c === 'pick')
                setByDate(false)
                if (c === 'never') onEnds(null)
                else if (c === '7') onEnds(inDays(7))
                else if (c === '30') onEnds(inDays(30))
              }}
            />
          </div>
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
          <Button type="submit" variant="outline" busy={busy && byDate && tps.set} disabled={busy || !day || past}>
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

function Site({
  v,
  busy,
  onSite,
  onCheck,
}: {
  v: PageSharing
  busy: boolean
  onSite: (on: boolean) => void
  onCheck?: () => void
}) {
  const withheld = v.site.withheld.join(tfl.refused.join)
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
      <Reveal open={v.site.on && withheld !== ''}>
        <div className="grid justify-items-start gap-2 pb-1">
          <p role="status" className="text-xs break-words text-destructive">
            {tfl.withheld.atPage(withheld)}
          </p>
          {onCheck && (
            <Button type="button" variant="outline" size="sm" className="touch-hit-y" disabled={busy} onClick={onCheck}>
              {tfl.withheld.checkAgain}
            </Button>
          )}
        </div>
      </Reveal>
      <Reveal open={v.site.on && withheld === ''}>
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
  onAdd,
  named,
  onBack,
  notice,
}: {
  space: string
  page: string
  unblocks: boolean
  onBlock: (p: PageOpener) => void
  onUnblock: (p: PageOpener) => void
  // Adds one of them by name; undefined where that cannot be done. `named`: who is there by name.
  onAdd?: (p: PageOpener) => void
  named: ReadonlySet<string>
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
        <ScrollDown className="max-h-[min(20rem,45dvh)] min-w-0 overflow-x-hidden overscroll-contain">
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
                  <span className="flex shrink-0 items-center gap-1">
                    {onAdd && !named.has(p.id) && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={tps.addNamed(p.name)}
                        onClick={() => onAdd(p)}
                      >
                        {tps.addAs}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={tps.blockNamed(p.name)}
                      onClick={() => onBlock(p)}
                    >
                      {tps.block}
                    </Button>
                  </span>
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
        </ScrollDown>
      )}
      {notice}
      <div className="dialog-foot">
        <Button ref={back} type="button" variant="outline" onClick={onBack}>
          {tps.back}
        </Button>
      </div>
    </div>
  )
}
