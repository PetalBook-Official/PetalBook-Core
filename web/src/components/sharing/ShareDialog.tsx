// The Share dialog of a space or a page, in three parts: the people with access, general access (who else may open it,
// and what they may do), and the address to copy. Adding people, and each question before something becomes wider or is
// taken away, is a second step of the same dialog. A page has no access of its own: its dialog shows that of its space.

import { useEffect, useRef, useState, type RefObject } from 'react'
import { Link } from 'react-router'
import { Check, Copy } from 'lucide-react'
import { toast } from 'sonner'
import { useRemoveGroup, useRemoveMember } from '@/api/hooks'
import { peopleApi, usePickRunner } from '@/api/people'
import type { SpaceInfo } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { PickBody, type Pick } from '@/components/people/PickBody'
import { groupMemberError, memberError } from '@/components/settings/memberErrors'
import { settingsPath } from '@/components/settings/sections'
import { startRole, useSpaceRoleChoices } from '@/components/settings/SpaceRolePicker'
import type { SettingsState } from '@/components/settings/useSettings'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Steps } from '@/components/ui/motion'
import { NativeSelect } from '@/components/ui/native-select'
import { can } from '@/lib/permissions'
import { settingsPreload } from '@/lib/preload'
import { usePublicOrigin } from '@/lib/publicAddress'
import { useLastingNotice, type Notice } from '@/lib/useNotice'
import { t } from '@/i18n'
import { tg } from '@/i18n/groups'
import { tp } from '@/i18n/people'
import { tsh } from '@/i18n/sharing'
import type { Question } from './general'
import { GeneralAccessField, useGeneralControl, type GeneralControl } from './GeneralAccess'
import { PeopleList, SpaceMembersRow, useListView, useSpaceMembers, type Holder, type ListView } from './People'

export function ShareDialog({
  open,
  onOpenChange,
  space,
  page,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  space: SpaceInfo
  // The page shared, by its title; without one it is the space.
  page?: string
}) {
  // The first thing to do here is copying the link: the focus is on that button. In a field it would open the keyboard
  // of a phone over the sheet.
  const copy = useRef<HTMLButtonElement>(null)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent sheet className="sm:max-w-lg" initialFocus={copy}>
        <Body space={space} page={page} copy={copy} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

// Mounted only while open (and while it closes): it starts on its first step each time.
function Body({
  space,
  page,
  copy,
  onClose,
}: {
  space: SpaceInfo
  page?: string
  copy: RefObject<HTMLButtonElement | null>
  onClose: () => void
}) {
  const control = useGeneralControl(space)
  const people = useLastingNotice()
  const removal = useRemoval(space, people)
  const [adding, setAdding] = useState(false)
  const view = useListView()
  // Back on the first step the focus returns to where the second was opened from (`data-return`).
  const back = useRef('')
  const step = adding ? 'add' : removal.asking ? 'remove' : control.asking ? 'confirm' : 'main'
  // From the answer that lists the people: whether the space stays open to who is taken out.
  const stays = useSpaceMembers(space).data?.general
    ? (control.query.data?.organization?.name ?? tsh.theOrganization)
    : undefined
  return (
    <Steps step={step} depth={step === 'main' ? 0 : 1} className="flex min-w-0 flex-col gap-4">
      {step === 'add' ? (
        <AddPeople key="add" space={space} onBack={() => setAdding(false)} />
      ) : step === 'remove' ? (
        <Ask
          key="remove"
          question={removalQuestion(removal.asking!, stays)}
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
          page={page}
          copy={copy}
          back={back}
          people={people}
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

// Taking someone out: asked first, then the list is shown again at once, with their row on its way out.
function useRemoval(space: SpaceInfo, notice: Notice) {
  const member = useRemoveMember(space.id)
  const group = useRemoveGroup(space.id)
  const [asking, setAsking] = useState<Holder | null>(null)
  const [leaving, setLeaving] = useState<string | null>(null)
  const remove = async (h: Holder) => {
    notice.say('')
    setLeaving(h.id)
    try {
      if (h.kind === 'person') await member.mutateAsync(h.id)
      else await group.mutateAsync(h.id)
      toast.success(h.kind === 'person' ? t.members.removed(h.name) : tg.space.removed(h.name))
    } catch (e) {
      notice.say(h.kind === 'person' ? memberError(e) : groupMemberError(e))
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
function removalQuestion(h: Holder, org?: string): Question {
  if (h.kind === 'group')
    return {
      title: tg.space.removeTitle,
      text: org ? tsh.removeStill(h.name, org) : tg.space.removeHelp(h.name),
      confirm: tg.space.removeConfirm,
    }
  const text = org ? tsh.removeStill(h.name, org) : h.inGroup ? tsh.removeInGroup(h.name) : t.members.removeHelp(h.name)
  return { title: t.members.removeTitle, text, confirm: t.members.removeConfirm }
}

const ACTIONS = 'flex justify-end gap-2 max-sm:pb-[env(safe-area-inset-bottom)] phone:*:flex-1'

// A question of its own step. The focus is on the way back.
function Ask({
  question,
  busy = false,
  destructive = false,
  onBack,
  onConfirm,
}: {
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
  const add = usePickRunner(
    (rows, dryRun) => peopleApi.spaceBatch(space.id, rows, dryRun),
    // Back in the list before it is read again: the new rows come in there.
    () => {
      toast.success(tp.addedN(selected.size))
      onBack()
    },
  )
  const submit = async () => {
    setBusy(true)
    notice.hold()
    try {
      await add([...selected.values()], role)
    } catch (e) {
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
        excluded={new Set(members.data?.members.map((m) => m.userId))}
        scope={{ space: space.id }}
      />
      <div className="grid gap-1.5 sm:max-w-56">
        <Label htmlFor="share-people-role">{tp.role}</Label>
        <NativeSelect id="share-people-role" value={role} onChange={(e) => setRole(e.target.value)}>
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled} title={o.title}>
              {o.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      {/* It names everyone who was refused: many scroll. */}
      <FormNotice attempt={notice.attempt} stale={notice.stale} className="max-h-24 overflow-y-auto">
        {notice.text}
      </FormNotice>
      {/* In reach however many are found and chosen. */}
      <div className="sticky -bottom-4 -mx-4 -mb-4 border-t bg-popover px-4 pt-3 pb-4 max-sm:pb-[calc(1rem+env(safe-area-inset-bottom))] flex justify-end gap-2 phone:*:flex-1">
        <Button type="button" variant="outline" disabled={busy} onClick={onBack}>
          {tsh.back}
        </Button>
        <Button type="button" busy={busy} disabled={selected.size === 0} onClick={() => void submit()}>
          {selected.size > 0 ? tp.addSelected(selected.size) : tp.addPeople}
        </Button>
      </div>
    </div>
  )
}

function Main({
  control,
  page,
  copy,
  back,
  people,
  leaving,
  view,
  onAdd,
  onRemove,
  onClose,
}: {
  control: GeneralControl
  page?: string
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
  const ofSpace = page === undefined
  const manage = can(space, 'members') && !space.personal
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!back.current) return
    const from = root.current?.querySelector<HTMLElement>(`[data-return="${CSS.escape(back.current)}"]`)
    ;(from ?? copy.current)?.focus()
  }, [back, copy])
  const heading = ofSpace ? tsh.general : tsh.spaceAccess(space.name)
  return (
    <div ref={root} className="flex min-w-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="pr-8 leading-snug break-words">{tsh.shareTitle(page ?? space.name)}</DialogTitle>
      </DialogHeader>
      {/* It looks like the field it opens, which is on a step of its own with what it finds. */}
      {ofSpace && manage && (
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
            {ofSpace ? (
              <PeopleList space={space} notice={people} leaving={leaving} view={view} onRemove={onRemove} />
            ) : (
              <SpaceMembersRow space={space} />
            )}
          </section>
          <section className="grid min-w-0 gap-2" aria-labelledby="share-general-title">
            <h3 id="share-general-title" className="text-sm font-medium break-words">
              {heading}
            </h3>
            {!ofSpace && <p className="-mt-1 text-xs text-muted-foreground">{tsh.allPages}</p>}
            <GeneralAccessField control={control} label={heading} />
          </section>
        </>
      )}
      <Footer button={copy} onClose={onClose} />
    </div>
  )
}

// Always in view at the bottom edge. The address copied is the one of what is shared: the page or the home of the space, at
// the address other people reach (lib/publicAddress). Where there is none to give, there is no link.
function Footer({ button, onClose }: { button: RefObject<HTMLButtonElement | null>; onClose: () => void }) {
  const origin = usePublicOrigin()
  const [path] = useState(() => window.location.pathname)
  const url = origin === null ? null : origin + path
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!copied) return
    const later = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(later)
  }, [copied])
  const copy = () => {
    setFailed(false)
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(url ?? ''))
      .then(
        () => setCopied(true),
        () => setFailed(true),
      )
  }
  const Icon = copied ? Check : Copy
  return (
    <div className="sticky -bottom-4 -mx-4 -mb-4 grid min-w-0 border-t bg-popover px-4 pt-3 pb-4 max-sm:pb-[calc(1rem+env(safe-area-inset-bottom))]">
      <FormNotice className="mb-3">{failed ? tsh.copyFailed : ''}</FormNotice>
      <div className="flex min-w-0 justify-between gap-2 phone:*:flex-1">
        {url !== null && (
          <Button ref={button} type="button" variant="outline" onClick={copy}>
            <Icon key={String(copied)} aria-hidden="true" className="pb-fade" />
            {/* Both sets of words take the room of the longer: the button keeps its width. */}
            <span className="grid text-center *:[grid-area:1/1]">
              <span className={copied ? 'invisible' : 'pb-fade'}>{tsh.copyLink}</span>
              <span className={copied ? 'pb-fade' : 'invisible'}>{tsh.linkCopied}</span>
            </span>
          </Button>
        )}
        <Button ref={url === null ? button : undefined} type="button" className="ml-auto" onClick={onClose}>
          {tsh.done}
        </Button>
      </div>
      <span role="status" className="sr-only">
        {copied ? tsh.linkCopied : ''}
      </span>
    </div>
  )
}
