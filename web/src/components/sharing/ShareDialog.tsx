// The Share dialog of a space, in three parts: the people with access, general access (who else may open it,
// and what they may do), and the address to copy. Open to anyone with its link, the space has the link's rows too: its
// end date, replacing it, and who opened it. Adding people, that list, and each question before something becomes wider
// or is taken away, is a second step of the same dialog. The dialog of a page (PageShareDialog) has the same frame.

import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Link } from 'react-router'
import { Check, Copy } from 'lucide-react'
import { toast } from 'sonner'
import {
  useBlockSpaceOpener,
  useRemoveGroup,
  useRemoveMember,
  useRenewSpaceLink,
  useSetSpaceLinkEnds,
  useSpaceOpeners,
  useWithdrawAddress,
} from '@/api/hooks'
import { peopleApi, PickRefusal, usePickRunner } from '@/api/people'
import { invitedIds, useInvitesTo } from '@/api/spaceInvites'
import { tbl } from '@/i18n/blocking'
import type { PageOpener, SpaceInfo, SpaceSharing } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { InviteNotes } from '@/components/people/InviteNotes'
import { ADDING_UNSAID, inviteRole } from '@/components/people/inviteRules'
import { PickBody, type Pick } from '@/components/people/PickBody'
import { RoleField } from '@/components/people/RoleField'
import { groupMemberError, memberError } from '@/components/settings/memberErrors'
import { settingsPath } from '@/components/settings/sections'
import { startRole, useSpaceRoleChoices } from '@/components/settings/SpaceRolePicker'
import type { SettingsState } from '@/components/settings/useSettings'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Reveal, Steps } from '@/components/ui/motion'
import { failureText } from '@/lib/failure'
import { isLinkStep } from '@/lib/pageAddress'
import { can } from '@/lib/permissions'
import { settingsPreload } from '@/lib/preload'
import { usePublicOrigin } from '@/lib/publicAddress'
import { canSendOut, failureWords, rectOf, sendable, sendOut } from '@/lib/sendOut'
import { useLastingNotice, type Notice } from '@/lib/useNotice'
import { t } from '@/i18n'
import { tg } from '@/i18n/groups'
import { tps } from '@/i18n/pageSharing'
import { tp } from '@/i18n/people'
import { tso } from '@/i18n/sendOut'
import { tsh } from '@/i18n/sharing'
import type { Question } from './general'
import { GeneralAccessField, useGeneralControl, type GeneralControl } from './GeneralAccess'
import { LinkRows, Opened, OpenedRow, ended } from './LinkParts'
import { PeopleList, useListView, useSpaceMembers, type Holder, type ListView } from './People'
import { LayerFoot } from '@/components/ui/layerHead'

export function ShareDialog({
  open,
  onOpenChange,
  space,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  space: SpaceInfo
}) {
  // The first thing to do here is copying the link: the focus is on that button. In a field it would open the keyboard
  // of a phone over the sheet.
  const copy = useRef<HTMLButtonElement>(null)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent sheet className="sm:max-w-lg" initialFocus={copy}>
        <Body space={space} copy={copy} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

// Mounted only while open (and while it closes): it starts on its first step each time.
function Body({
  space,
  copy,
  onClose,
}: {
  space: SpaceInfo
  copy: RefObject<HTMLButtonElement | null>
  onClose: () => void
}) {
  const control = useGeneralControl(space)
  const people = useLastingNotice()
  const removal = useRemoval(space, people)
  const [adding, setAdding] = useState(false)
  const view = useListView()
  const link = useSpaceLink(space, control)
  // Back on the first step the focus returns to where the second was opened from (`data-return`).
  const back = useRef('')
  const step = adding
    ? 'add'
    : removal.asking
      ? 'remove'
      : control.asking
        ? 'confirm'
        : link.asked
          ? 'link'
          : link.blocking
            ? 'block'
            : link.listed
              ? 'opened'
              : 'main'
  // From the answer that lists the people: whether the space stays open to who is taken out.
  const stays = useSpaceMembers(space).data?.general
    ? (control.query.data?.organization?.name ?? tsh.theOrganization)
    : undefined
  return (
    <Steps step={step} depth={step === 'main' ? 0 : step === 'block' ? 2 : 1} className="flex min-w-0 flex-col gap-4">
      {step === 'add' ? (
        <AddPeople key="add" space={space} onBack={() => setAdding(false)} />
      ) : step === 'remove' ? (
        <Ask
          key="remove"
          question={removalQuestion(removal.asking!, stays, space.name)}
          destructive
          onBack={removal.cancel}
          onConfirm={() => {
            back.current = 'add'
            removal.confirm()
          }}
        />
      ) : step === 'confirm' ? (
        <Ask
          key="confirm"
          question={control.question}
          busy={control.sent !== null}
          onBack={control.cancel}
          onConfirm={control.confirm}
        />
      ) : step === 'link' ? (
        <Ask
          key="link"
          question={link.asked!.question}
          destructive={link.asked!.destructive}
          onBack={link.drop}
          onConfirm={link.confirm}
        />
      ) : step === 'block' ? (
        <Ask
          key="block"
          question={{ title: tps.blockTitle(link.blocking!.name), text: tsh.blockText, confirm: tps.block }}
          destructive
          onBack={() => link.setBlocking(null)}
          onConfirm={() => {
            link.setBlock(link.blocking!, true)
            link.setBlocking(null)
          }}
        />
      ) : step === 'opened' ? (
        <SpaceOpened key="opened" space={space.id} link={link} unblocks={!!control.query.data?.canLink} />
      ) : (
        <Main
          key="main"
          control={{
            ...control,
            choose: (g) => {
              back.current = g.who === control.query.data?.general.who ? 'general-what' : 'general-who'
              control.choose(g)
            },
          }}
          copy={copy}
          back={back}
          people={people}
          link={{
            ...link,
            renew: () => {
              back.current = 'page-renew'
              link.renew()
            },
            ends: (ends) => {
              back.current = 'page-ends'
              link.ends(ends)
            },
            list: () => {
              back.current = 'page-opened'
              link.list()
            },
          }}
          leaving={removal.leaving}
          view={view}
          onAdd={() => {
            back.current = 'add'
            people.say('')
            setAdding(true)
          }}
          onRemove={(h) => {
            back.current = h.id
            removal.ask(h)
          }}
          onClose={onClose}
        />
      )}
    </Steps>
  )
}

// The link of the space: what its rows do, and the questions that stand before some of it.
function useSpaceLink(space: SpaceInfo, control: GeneralControl) {
  const setEnds = useSetSpaceLinkEnds(space.id)
  const renew = useRenewSpaceLink(space.id)
  const block = useBlockSpaceOpener(space.id)
  const notice = useLastingNotice()
  const [asked, setAsked] = useState<{ question: Question; run: () => void; destructive?: boolean } | null>(null)
  const [listed, setListed] = useState(false)
  const [blocking, setBlocking] = useState<PageOpener | null>(null)
  const v = control.query.data
  const org = v?.organization?.name
  const attempt = async (call: () => Promise<unknown>, done: string, failed: string) => {
    notice.say('')
    try {
      await call()
      toast.success(done)
    } catch (e) {
      notice.say(t.fmt.labeled(failed, failureText(e)))
    }
  }
  const saveEnds = (ends: string | null) => void attempt(() => setEnds.mutateAsync(ends), tps.endsSet, tps.endsFailed)
  return {
    notice,
    busy: setEnds.isPending || renew.isPending,
    asked,
    drop: () => setAsked(null),
    confirm: () => {
      setAsked(null)
      asked?.run()
    },
    listed,
    list: () => {
      notice.say('')
      setListed(true)
    },
    unlist: () => setListed(false),
    blocking,
    setBlocking,
    setBlock: (person: PageOpener, on: boolean) =>
      void attempt(
        () => block.mutateAsync({ user: person.id, block: on }),
        on ? tps.blockedNow(person.name) : tps.unblocked(person.name),
        tps.blockFailed,
      ),
    renew: () => {
      if (!v?.link) return
      const r = tps.ask.renew
      setAsked({
        question: { title: r.title, text: r.text(v.link.opened), confirm: r.confirm },
        destructive: true,
        run: () => void attempt(() => renew.mutateAsync(undefined), tps.renewed, tps.renewFailed),
      })
    },
    ends: (ends: string | null) => {
      if (!v?.link) return
      // A link that has ended opens again with another end: more people can read the space.
      if (!ended(v.link.ends)) return saveEnds(ends)
      const text = v.general.access === 'edit' ? tsh.linkEditText(space.name) : tsh.linkText(space.name)
      setAsked({
        question: {
          title: tps.ask.revive.title,
          text: org ? `${text} ${tps.ask.everyone(org)}` : text,
          confirm: tps.ask.revive.confirm,
        },
        run: () => saveEnds(ends),
      })
    },
  }
}

type SpaceLink = ReturnType<typeof useSpaceLink>

// Who opened the link, a step of its own; read only while it is there.
function SpaceOpened({ space, link, unblocks }: { space: string; link: SpaceLink; unblocks: boolean }) {
  return (
    <Opened
      list={useSpaceOpeners(space)}
      unblocks={unblocks}
      named={NOBODY}
      onBlock={link.setBlocking}
      onUnblock={(p) => link.setBlock(p, false)}
      onBack={link.unlist}
      notice={
        <FormNotice attempt={link.notice.attempt} stale={link.notice.stale}>
          {link.notice.text}
        </FormNotice>
      }
    />
  )
}
const NOBODY: ReadonlySet<string> = new Set()

// Taking someone out: asked first, then the list is shown again at once, with their row on its way out.
function useRemoval(space: SpaceInfo, notice: Notice) {
  const member = useRemoveMember(space.id)
  const group = useRemoveGroup(space.id)
  const address = useWithdrawAddress(space.id)
  const [asking, setAsking] = useState<Holder | null>(null)
  const [leaving, setLeaving] = useState<string | null>(null)
  const remove = async (h: Holder) => {
    notice.say('')
    setLeaving(h.id)
    try {
      // Withdrawing an invitation is the same request as removing a member.
      if (h.kind === 'group') await group.mutateAsync(h.id)
      else if (h.kind === 'address') await address.mutateAsync(h.id)
      else await member.mutateAsync(h.id)
      toast.success(
        h.kind === 'group'
          ? tg.space.removed(h.name)
          : h.kind === 'invited' || h.kind === 'address'
            ? tbl.members.withdrawn
            : t.members.removed(h.name),
      )
    } catch (e) {
      notice.say(h.kind === 'group' ? groupMemberError(e) : memberError(e))
    } finally {
      setLeaving(null)
    }
  }
  return {
    asking,
    leaving,
    ask: setAsking,
    cancel: () => setAsking(null),
    confirm: () => {
      setAsking(null)
      if (asking) void remove(asking)
    },
  }
}

// `org`: the space is open to it, so who is removed can go on opening the space. So can someone in a group that stays.
function removalQuestion(h: Holder, org?: string, space = ''): Question {
  if (h.kind === 'invited' || h.kind === 'address')
    return {
      title: tbl.members.withdrawTitle(h.name),
      text: tbl.members.withdrawText(space),
      confirm: tbl.members.withdrawConfirm,
    }
  if (h.kind === 'group')
    return {
      title: tg.space.removeTitle,
      text: org ? tsh.removeStill(h.name, org) : tg.space.removeHelp(h.name),
      confirm: tg.space.removeConfirm,
    }
  const text = org ? tsh.removeStill(h.name, org) : h.inGroup ? tsh.removeInGroup(h.name) : t.members.removeHelp(h.name)
  return { title: t.members.removeTitle, text, confirm: t.members.removeConfirm }
}

const ACTIONS = 'dialog-foot'

// A question of its own step. The focus is on the way back.
export function Ask({
  question,
  busy = false,
  destructive = false,
  extra,
  onBack,
  onConfirm,
}: {
  // Another way on than the two, at the start of their row.
  extra?: ReactNode
  question: Question
  busy?: boolean
  destructive?: boolean
  onBack: () => void
  onConfirm: () => void
}) {
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => back.current?.focus(), [])
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="pr-8 leading-snug break-words">{question.title}</DialogTitle>
        <DialogDescription className="break-words">{question.text}</DialogDescription>
      </DialogHeader>
      <div className={ACTIONS}>
        {extra}
        <Button ref={back} type="button" variant="outline" disabled={busy} onClick={onBack}>
          {tsh.back}
        </Button>
        <Button type="button" variant={destructive ? 'destructive' : 'default'} busy={busy} onClick={onConfirm}>
          {question.confirm}
        </Button>
      </div>
    </div>
  )
}

// The names chosen, and one role for all of them. Pressing the button is the confirmation.
function AddPeople({ space, onBack }: { space: SpaceInfo; onBack: () => void }) {
  const members = useSpaceMembers(space)
  const { options } = useSpaceRoleChoices(space.id, true)
  const [selected, setSelected] = useState<Map<string, Pick>>(new Map())
  const [chosen, setRole] = useState<string | null>(null)
  const role = chosen ?? startRole(options, 'viewer')
  const [busy, setBusy] = useState(false)
  const notice = useLastingNotice()
  const invites = useInvitesTo(space)
  // What is said of the invitation waits for the answer; choosing an address does not.
  const told = members.data && (members.data.adding ?? ADDING_UNSAID)
  const invite = invites ? (told ?? ADDING_UNSAID) : undefined
  const picked = inviteRole(options, role, selected.keys())
  const add = usePickRunner(
    (rows, dryRun) => peopleApi.spaceBatch(space.id, rows, dryRun),
    // Back in the list before it is read again: the new rows come in there.
    () => {
      toast.success(invites ? tbl.members.sent(selected.size) : tp.addedN(selected.size))
      onBack()
    },
    invites,
  )
  const submit = async () => {
    setBusy(true)
    notice.hold()
    try {
      await add([...selected.values()], picked.role)
    } catch (e) {
      // What went in is not chosen any more.
      if (e instanceof PickRefusal) setSelected((now) => new Map([...now].filter(([, x]) => !e.done.has(x.key))))
      notice.say(e instanceof Error ? e.message : tp.failed)
    }
    setBusy(false)
  }
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="pr-8 leading-snug break-words">{tsh.addTitle(space.name)}</DialogTitle>
      </DialogHeader>
      <PickBody
        kind="people"
        label={tsh.addPeople}
        selected={selected}
        setSelected={setSelected}
        excluded={
          new Set([...(members.data?.members.map((m) => m.userId) ?? []), ...invitedIds(members.data?.invited)])
        }
        scope={{ space: space.id }}
        invite={invite}
      />
      <div className="grid gap-1.5 sm:max-w-56">
        <Label htmlFor="share-people-role">{tp.role}</Label>
        <RoleField id="share-people-role" value={picked.role} options={picked.options} onChange={setRole} />
      </div>
      <InviteNotes address={picked.address} adding={invites ? told : undefined} />
      {/* It names everyone who was refused: many scroll. */}
      <FormNotice attempt={notice.attempt} stale={notice.stale} className="max-h-24 overflow-y-auto">
        {notice.text}
      </FormNotice>
      {/* In reach however many are found and chosen. */}
      <LayerFoot data-slot="share-dialog-footer" className="dialog-foot">
        <Button type="button" variant="outline" disabled={busy} onClick={onBack}>
          {tsh.back}
        </Button>
        <Button type="button" busy={busy} disabled={selected.size === 0} onClick={() => void submit()}>
          {invites
            ? selected.size > 0
              ? tbl.members.inviteSelected(selected.size)
              : tbl.members.invite
            : selected.size > 0
              ? tp.addSelected(selected.size)
              : tp.addPeople}
        </Button>
      </LayerFoot>
    </div>
  )
}

function Main({
  control,
  copy,
  back,
  people,
  link,
  leaving,
  view,
  onAdd,
  onRemove,
  onClose,
}: {
  link: SpaceLink
  control: GeneralControl
  copy: RefObject<HTMLButtonElement | null>
  back: RefObject<string>
  people: Notice
  leaving: string | null
  view: ListView
  onAdd: () => void
  onRemove: (h: Holder) => void
  onClose: () => void
}) {
  const { space } = control
  const manage = can(space, 'members') && !space.personal
  const v = control.query.data
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!back.current) return
    const from = root.current?.querySelector<HTMLElement>(`[data-return="${CSS.escape(back.current)}"]`)
    ;(from ?? copy.current)?.focus()
  }, [back, copy])
  return (
    <div ref={root} className="flex min-w-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="pr-8 leading-snug break-words">{tsh.shareTitle(space.name)}</DialogTitle>
      </DialogHeader>
      {/* It looks like the field it opens, which is on a step of its own with what it finds. */}
      {manage && (
        <button
          type="button"
          data-return="add"
          onClick={onAdd}
          className="min-h-9 touch-hit-y w-full min-w-0 cursor-text rounded-lg border border-input bg-background px-2.5 py-1.5 text-left text-sm text-muted-foreground outline-none transition-colors hover:bg-muted/50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:text-base dark:bg-input/30"
        >
          {tsh.addPeople}
        </button>
      )}
      {space.personal ? (
        <p className="text-sm text-muted-foreground">{tsh.personalSpace}</p>
      ) : (
        <>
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
            <PeopleList space={space} notice={people} leaving={leaving} view={view} onRemove={onRemove} />
          </section>
          <section className="grid min-w-0 gap-2" aria-labelledby="share-general-title">
            <h3 id="share-general-title" className="text-sm font-medium break-words">
              {tsh.general}
            </h3>
            <GeneralAccessField control={control} label={tsh.general} />
          </section>
          <SpaceLinkRows v={v} link={link} />
        </>
      )}
      <SpaceFooter v={v} title={space.name} button={copy} onClose={onClose} />
    </div>
  )
}

// The rows of the space's link, where it has one and the caller may see them.
function SpaceLinkRows({ v, link }: { v: SpaceSharing | undefined; link: SpaceLink }) {
  const there = !!v && isLinkStep(v.general.who) && !!v.link
  const may = !!v && (!!v.canLink || v.narrowOnly)
  return (
    <>
      <Reveal open={there}>
        {there && (
          <LinkRows
            ends={v.link!.ends}
            canChange={may}
            canRenew={!!v.canLink}
            busy={link.busy}
            onEnds={link.ends}
            onRenew={link.renew}
          />
        )}
      </Reveal>
      <Reveal open={there && may}>
        <OpenedRow opened={v?.link?.opened ?? 0} onClick={link.list} />
      </Reveal>
      <FormNotice attempt={link.notice.attempt} stale={link.notice.stale}>
        {link.notice.text}
      </FormNotice>
    </>
  )
}

// The link of the space where general access has one (nothing for who may not see it); else the address of the space's
// home, at the address other people reach (lib/publicAddress).
function SpaceFooter({
  v,
  title,
  button,
  onClose,
}: {
  v: SpaceSharing | undefined
  title: string
  button: RefObject<HTMLButtonElement | null>
  onClose: () => void
}) {
  const origin = usePublicOrigin()
  const [path] = useState(() => window.location.pathname)
  const linked = !!v && isLinkStep(v.general.who) && !!v.link
  const url = linked ? v.link!.url || null : origin === null ? null : origin + path
  return <Footer url={url} title={title} off={linked && ended(v.link!.ends)} button={button} onClose={onClose} />
}

// Always in view at the bottom edge. Where there is no address to give, there is no link. Where there is a sheet to send
// it with, "Send link" takes the place of "Done" (the dialog is closed by its corner).
export function Footer({
  url,
  title,
  off = false,
  button,
  onClose,
}: {
  url: string | null
  // What the sheet calls the link.
  title?: string
  // The address opens nothing now (a link that has ended).
  off?: boolean
  button: RefObject<HTMLButtonElement | null>
  onClose: () => void
}) {
  const [copied, setCopied] = useState(false)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    if (!copied) return
    const later = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(later)
  }, [copied])
  const copy = () => {
    setProblem('')
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(url ?? ''))
      .then(
        () => setCopied(true),
        () => setProblem(tsh.copyFailed),
      )
  }
  const sends = url !== null && sendable(url) && canSendOut()
  // Called from the press itself: a browser opens its sheet for nothing else.
  const send = (at: HTMLElement) => {
    setProblem('')
    void sendOut({ title, url: url!, at: rectOf(at) }).then(
      (failure) => failure && setProblem(failureWords(tso.failed, failure)),
    )
  }
  const Icon = copied ? Check : Copy
  return (
    <LayerFoot data-slot="share-dialog-footer" className="mt-auto grid min-w-0">
      <FormNotice className="mb-3">{problem}</FormNotice>
      <div className="dialog-foot">
        {url !== null && (
          <Button ref={button} type="button" variant="outline" className="mr-auto" disabled={off} onClick={copy}>
            <Icon key={String(copied)} aria-hidden="true" className="pb-fade" />
            {/* Both sets of words take the room of the longer: the button keeps its width. */}
            <span className="grid text-center *:[grid-area:1/1]">
              <span className={copied ? 'invisible' : 'pb-fade'}>{tsh.copyLink}</span>
              <span className={copied ? 'pb-fade' : 'invisible'}>{tsh.linkCopied}</span>
            </span>
          </Button>
        )}
        {sends ? (
          <Button type="button" disabled={off} onClick={(e) => send(e.currentTarget)}>
            {tso.sendLink}
          </Button>
        ) : (
          <Button ref={url === null ? button : undefined} type="button" onClick={onClose}>
            {tsh.done}
          </Button>
        )}
      </div>
      <span role="status" className="sr-only">
        {copied ? tsh.linkCopied : ''}
      </span>
    </LayerFoot>
  )
}
