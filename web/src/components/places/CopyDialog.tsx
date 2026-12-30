// Copying the pages and to-dos of this device to the account (docs/design/apps.md §6.8): what is copied, how far it is,
// and what was not copied, in one window. The run goes on while it is closed (lib/copyRun).

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, TriangleAlert } from 'lucide-react'
import { apiErrorText } from '@/i18n/apiErrors'
import { ApiError, isNewer } from '@/api/client'
import { errorMessage } from '@/api/hooks'
import { Spinner } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ListEnd, ListSearch, useLongList } from '@/components/ui/long-list'
import { Arrive, Reveal, Steps } from '@/components/ui/motion'
import { ProgressBar } from '@/components/ui/progress-bar'
import { SteadyLabel } from '@/components/ui/steady-label'
import { tcp } from '@/i18n/copyPages'
import { formatBytes } from '@/lib/bytes'
import {
  closeCopy,
  complete,
  showCopy,
  startCopy,
  summary,
  useCopyOffer,
  useCopyOffline,
  usePersonalSpace,
  settleCopies,
  type CopyOffer,
  type CopyRun,
} from '@/lib/copyRun'
import { notTaken, type SpaceResult } from '@/lib/copyToAccount'
import { deviceLocal } from '@/api/deviceLocal'
import { typeWords } from '@/lib/typeWords'
import { CARD_EDGE } from '@/lib/density'
import { fileTooLargeText } from '@/lib/fileTooLarge'
import { joinList } from '@/lib/list'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { canWrite } from '@/lib/permissions'
import { shortDate } from '@/lib/time'
import { spaceUrls } from '@/lib/urls'

const BOX = 'divide-y divide-border/60 rounded-md border text-sm'
// How many rows a list starts with, and how many more a press adds.
const ROWS = 50

/** The question and what it says, for these spaces and to-dos. The window that chooses says the rest. */
export function copyWords(offer: Pick<CopyOffer, 'spaces' | 'todos'>): { title: string; body: string } {
  const { spaces, todos } = offer
  if (!spaces.length) return { title: tcp.titleTodos, body: tcp.bodyTodos(todos) }
  const pages = spaces.reduce((n, s) => n + s.pages, 0)
  const names = spaces.length > 3 ? tcp.spaces(spaces.length) : joinList(spaces.map((s) => tcp.quoted(s.name)))
  return todos
    ? { title: tcp.titleBoth, body: tcp.bodyBoth(pages, names, todos) }
    : { title: tcp.title, body: tcp.body(pages, names) }
}

export function CopyDialog({ who, open, run: now }: { who: string; open: boolean; run: CopyRun | null }) {
  // On its way out it says what it said.
  const [run, setRun] = useState(now)
  if (open && run !== now) setRun(now)
  const step = !run ? 'choose' : run.running ? 'copying' : 'result'
  const close = () => closeCopy()
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent scroll data-slot="copy-pages" className="sm:max-w-lg">
        <Steps
          step={step}
          depth={step === 'choose' ? 0 : step === 'copying' ? 1 : 2}
          // (Its parts keep their height, but for the one that scrolls.)
          className="-m-4 flex min-h-0 flex-col gap-4 overflow-x-clip p-4 *:data-[slot=dialog-body]:shrink"
        >
          {step === 'choose' ? (
            <Choose key="choose" who={who} onClose={close} />
          ) : step === 'copying' ? (
            <Copying key="copying" run={run!} />
          ) : (
            <Result key="result" run={run!} onClose={close} />
          )}
        </Steps>
      </DialogContent>
    </Dialog>
  )
}

// --- what to copy --------------------------------------------------------------------------

function Choose({ who, onClose }: { who: string; onClose: () => void }) {
  const qc = useQueryClient()
  const offer = useCopyOffer(who)
  const personal = usePersonalSpace(who)
  const offline = useCopyOffline()
  const own = personal.data
  const [question, setQuestion] = useState<{
    names: string[]
    spaces: { id: string; name: string }[]
    todos: boolean
  } | null>(null)
  const target = canWrite(own ?? undefined) ? own!.id : null
  // What an interrupted copy came to is read before it is offered again.
  const [looked, setLooked] = useState(false)
  const interrupted = Object.values(offer.data?.record.spaces ?? {}).some((s) => s.state === 'sending')
  const looks = interrupted && !looked && !offline && target !== null
  useEffect(() => {
    if (!looks) return
    let gone = false
    void settleCopies(who, target!)
      .catch(() => undefined)
      .then(() => !gone && setLooked(true))
    return () => {
      gone = true
    }
  }, [looks, who, target])

  if (offer.isError && !offer.data)
    return (
      <>
        <DialogHeader>
          <DialogTitle>{tcp.chooseTitle}</DialogTitle>
          <DialogDescription>{isNewer(offer.error) ? apiErrorText('newer', {}) : tcp.unread}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {tcp.close}
          </Button>
          {!isNewer(offer.error) && (
            <Button busy={offer.isFetching} onClick={() => void offer.refetch()}>
              {tcp.retry}
            </Button>
          )}
        </DialogFooter>
      </>
    )
  const waiting = !offer.data || looks || (!offline && personal.isPending)
  const copy = (spaces: { id: string; name: string }[], todos: boolean) => startCopy(qc, who, target, { spaces, todos })
  // Files the personal space does not take are named before anything is sent.
  const ask = async (spaces: { id: string; name: string }[], todos: boolean) => {
    const names = await notTaken(deviceLocal, spaces, own?.attachmentTypes)
    if (names.length) setQuestion({ names, spaces, todos })
    else copy(spaces, todos)
  }
  if (question)
    return (
      <NotTaken
        names={question.names}
        rule={own?.attachmentTypes ?? []}
        onBack={() => setQuestion(null)}
        onGoOn={() => copy(question.spaces, question.todos)}
      />
    )
  return (
    <Arrive
      waiting={
        waiting && (
          <DialogHeader>
            <DialogTitle>{tcp.chooseTitle}</DialogTitle>
            <div className="flex h-24 items-center justify-center">
              <Spinner />
            </div>
          </DialogHeader>
        )
      }
    >
      {offer.data && (
        <Options
          offer={offer.data}
          offline={offline}
          writable={target !== null || (offline && own === undefined)}
          onClose={onClose}
          onCopy={ask}
        />
      )}
    </Arrive>
  )
}

function Options({
  offer,
  offline,
  writable,
  onClose,
  onCopy,
}: {
  offer: CopyOffer
  offline: boolean
  writable: boolean
  onClose: () => void
  onCopy: (spaces: { id: string; name: string }[], todos: boolean) => Promise<void>
}) {
  const [reading, setReading] = useState(false)
  const { record } = offer
  const doneBefore = (id: string) => record.spaces[id]?.state === 'done'
  const todosDone = record.todos?.state === 'done'
  // What a person changed; the rest is as it starts: what an interrupted copy left, else all that was not copied yet.
  const open = record.chosen
  const [picked, setPicked] = useState<Record<string, boolean>>({})
  const isOn = (id: string) => writable && (picked[id] ?? (open ? open.spaces.includes(id) : !doneBefore(id)))
  const todosOn = offer.todos > 0 && (picked.todos ?? (open ? open.todos : !todosDone))
  const chosen = offer.spaces.filter((s) => isOn(s.id))
  const none = chosen.length === 0 && !todosOn
  // With nothing chosen, as for all of it.
  const again =
    (none ? offer.spaces : chosen).every((s) => doneBefore(s.id)) && (todosDone || !(none ? offer.todos > 0 : todosOn))
  const about = !offer.todos ? tcp.choosePages : writable && offer.spaces.length ? tcp.chooseBoth : tcp.chooseTodos
  const list = useLongList(offer.spaces, (s) => s.name, { first: ROWS })
  const pick = (id: string, on: boolean) => setPicked((p) => ({ ...p, [id]: on }))
  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-8 leading-snug">{tcp.chooseTitle}</DialogTitle>
        {(writable || offer.todos > 0) && <DialogDescription className="text-pretty">{about}</DialogDescription>}
      </DialogHeader>
      <DialogBody>
        <Reveal open={!writable && offer.spaces.length > 0}>
          <p role="status" className="text-warning">
            {tcp.notWritable}
          </p>
        </Reveal>
        {list.search && <ListSearch value={list.query} onChange={list.setQuery} label={tcp.findSpace} />}
        <ul aria-label={tcp.choose} className={BOX}>
          {offer.todos > 0 && (
            <Row
              name={tcp.todos}
              note={[
                tcp.todoCount(offer.todos),
                record.todos?.state === 'done' && tcp.copiedOn(shortDate(new Date(record.todos.at))),
              ]}
              warning={
                record.todos?.state === 'sending' ? tcp.todosInterrupted : open?.todos ? tcp.unfinished : undefined
              }
              on={todosOn}
              onChange={(on) => pick('todos', on)}
            />
          )}
          {list.shown.map((s) => {
            const entry = record.spaces[s.id]
            return (
              <Row
                key={s.id}
                name={s.name}
                note={[tcp.pageCount(s.pages), entry?.state === 'done' && tcp.copiedOn(shortDate(new Date(entry.at)))]}
                warning={
                  entry?.state === 'sending'
                    ? tcp.interrupted
                    : entry?.state === 'partial'
                      ? tcp.partial(s.name)
                      : // (Pages written there since do not make it twice as many.)
                        (entry?.copied ?? 0) >= 2 * (entry?.pages || Infinity)
                        ? tcp.doubled(s.name, entry!.folder)
                        : entry && entry.skipped === undefined
                          ? tcp.unsure(s.name)
                          : open?.spaces.includes(s.id)
                            ? tcp.unfinished
                            : undefined
                }
                on={isOn(s.id)}
                disabled={!writable}
                onChange={(on) => pick(s.id, on)}
              />
            )
          })}
        </ul>
        <ListEnd none={list.none} next={list.next} onMore={list.showMore} />
        <Reveal open={chosen.some((s) => doneBefore(s.id))}>
          <p className="text-xs text-muted-foreground">{tcp.inFull}</p>
        </Reveal>
        <Reveal open={offline}>
          <p role="status" className="text-warning">
            {offer.spaces.length ? tcp.offline : tcp.offlineTodos}
          </p>
        </Reveal>
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          {tcp.cancel}
        </Button>
        <Button
          disabled={none || offline || reading}
          onClick={() => {
            setReading(true)
            void onCopy(
              chosen.map(({ id, name }) => ({ id, name })),
              todosOn,
            ).finally(() => setReading(false))
          }}
        >
          <SteadyLabel label={again ? tcp.again : tcp.copy} also={[tcp.again, tcp.copy]} />
        </Button>
      </DialogFooter>
    </>
  )
}

function Row({
  name,
  note,
  warning,
  on,
  disabled = false,
  onChange,
}: {
  name: string
  note: (string | false)[]
  warning?: string
  on: boolean
  disabled?: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <li>
      <label
        className={`${CHECK_LABEL} min-h-12 gap-x-3 px-3 py-2 ${CARD_EDGE} pointer-coarse:min-h-14 ${disabled ? 'opacity-60' : 'cursor-pointer'}`}
      >
        <Checkbox
          className={CHECK_LINE}
          checked={on}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span className="min-w-0">
          <span className="block [overflow-wrap:anywhere]">{name}</span>
          <span className="block text-xs text-muted-foreground">{note.filter(Boolean).join(' · ')}</span>
          {warning && <span className="block text-xs text-warning">{warning}</span>}
        </span>
      </label>
    </li>
  )
}

// --- what is left out ----------------------------------------------------------------------

function NotTaken({
  names,
  rule,
  onBack,
  onGoOn,
}: {
  names: string[]
  rule: readonly string[]
  onBack: () => void
  onGoOn: () => void
}) {
  const list = useLongList(names, (n) => n, { first: ROWS })
  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-8 leading-snug">{tcp.notTaken(names.length)}</DialogTitle>
        <DialogDescription className="text-pretty [overflow-wrap:anywhere]">
          {tcp.notTakenText(typeWords(rule))}
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        {list.search && <ListSearch value={list.query} onChange={list.setQuery} label={tcp.notTakenSearch} />}
        <ul className={BOX}>
          {list.shown.map((n) => (
            <li key={n} className={`px-3 py-2 break-all ${CARD_EDGE}`}>
              {n}
            </li>
          ))}
        </ul>
        <ListEnd none={list.none} next={list.next} onMore={list.showMore} />
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" onClick={onBack}>
          {tcp.back}
        </Button>
        <Button onClick={onGoOn}>{tcp.goOn}</Button>
      </DialogFooter>
    </>
  )
}

// --- while it goes on ----------------------------------------------------------------------

function Copying({ run }: { run: CopyRun }) {
  const step = run.step
  const title = step?.kind === 'todos' ? tcp.copyingTodos : tcp.copying
  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-8 leading-snug">{title}</DialogTitle>
        <DialogDescription>{tcp.mayClose}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-2" role="status">
        <ProgressBar done={step?.done ?? 0} total={step?.of ?? 1} label={title} />
        <p className="truncate text-xs text-muted-foreground">
          {step?.kind === 'space' ? step.name : step ? tcp.todos : '\u00a0'}
        </p>
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={() => showCopy(false)}>
          {tcp.close}
        </Button>
      </DialogFooter>
    </>
  )
}

// --- what became of it ---------------------------------------------------------------------

interface Left {
  text: string
  note?: string
}

const isFull = (e: unknown) => e instanceof ApiError && e.code === 'quota_exceeded'

/** What was not copied, or not for certain, each by its name. */
export function leftOf(run: CopyRun): Left[] {
  const { result } = run
  if (!result) return []
  const out: Left[] = []
  const ofSpace = (s: SpaceResult): void => {
    switch (s.kind) {
      case 'copied':
        for (const path of s.skipped) out.push({ text: path, note: tcp.leftOut(s.name) })
        if (s.more) out.push({ text: tcp.more(s.more), note: tcp.leftOut(s.name) })
        return
      case 'partial':
        return void out.push({ text: tcp.partial(s.name) })
      case 'tooLarge':
        return void out.push({
          text: s.limit === null ? tcp.tooMany(s.name, '20,000') : tcp.tooLarge(s.name, formatBytes(s.limit)),
        })
      case 'failed':
        return void out.push({
          text: tcp.notCopied(s.name),
          note: isFull(s.error) ? tcp.full : (fileTooLargeText(s.error) ?? errorMessage(s.error, tcp.failed)),
        })
      case 'unknown':
        return void out.push({ text: tcp.unknown(s.name, s.folder) })
      case 'notSent':
        return void out.push({ text: tcp.notCopied(s.name) })
    }
  }
  result.spaces.forEach(ofSpace)
  for (const u of run.unsaved) {
    const space = result.spaces.find((s) => s.space === u.space)
    if (space?.kind === 'copied' || space?.kind === 'partial')
      out.push({ text: u.title || tcp.untitled, note: tcp.unsaved(space.name) })
  }
  const why =
    result.todos?.error === undefined ? tcp.todoNotCopied : errorMessage(result.todos.error, tcp.todoNotCopied)
  for (const title of result.todos?.left ?? []) out.push({ text: title || tcp.untitledTodo, note: why })
  if (result.todos?.error !== undefined && !result.todos.left.length) out.push({ text: tcp.todosFailed, note: why })
  return out
}

/** What to look at in the account. All of it was copied, so it is not among what is left. */
export const checksOf = ({ result }: CopyRun): string[] =>
  (result?.spaces ?? []).flatMap((s) =>
    s.kind !== 'copied'
      ? []
      : [
          ...(s.before ? [tcp.before(s.name)] : []),
          ...(s.doubled ? [tcp.doubled(s.name, s.folder)] : []),
          ...(s.twice ? [tcp.twice(s.name, s.twice)] : []),
          ...(s.part ? [tcp.part(s.name, s.part)] : []),
          ...(s.unsure ? [tcp.unsure(s.name)] : []),
        ],
  )

function Result({ run, onClose }: { run: CopyRun; onClose: () => void }) {
  const navigate = useNavigate()
  const result = run.result!
  const left = leftOf(run)
  const list = useLongList(left, (l) => l.text, { first: ROWS })
  const checks = checksOf(run)
  const good = complete(result) && left.length === 0
  const Icon = good ? CheckCircle2 : TriangleAlert
  const copied = result.spaces.flatMap((s) => (s.kind === 'copied' || s.kind === 'partial' ? (s.pages ? [s] : []) : []))
  // One space: its own folder; more: the one that all of them are in.
  const folder = copied.length === 1 ? copied[0]!.folder : copied[0]?.folder.split('/')[0]
  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-start gap-2 pr-8 leading-snug">
          <Icon aria-hidden="true" className={`size-5 shrink-0 ${good ? 'text-brand' : 'text-warning'}`} />
          {left.length ? tcp.notAll : tcp.done}
        </DialogTitle>
        <DialogDescription role="status">{summary(result)}</DialogDescription>
      </DialogHeader>
      <DialogBody>
        {folder && <p className="[overflow-wrap:anywhere]">{tcp.where(folder)}</p>}
        {checks.map((text) => (
          <p key={text} className="text-pretty text-warning [overflow-wrap:anywhere]">
            {text}
          </p>
        ))}
        {left.length > 0 && (
          <section className="grid gap-2">
            <h3 className="text-sm font-medium">{tcp.leftTitle}</h3>
            {list.search && <ListSearch value={list.query} onChange={list.setQuery} label={tcp.findLeft} />}
            <ul className={BOX}>
              {list.shown.map((l, i) => (
                <li key={`${i}:${l.text}`} className={`grid gap-0.5 px-3 py-2 ${CARD_EDGE}`}>
                  <span className="[overflow-wrap:anywhere]">{l.text}</span>
                  {l.note && <span className="text-xs text-pretty text-muted-foreground">{l.note}</span>}
                </li>
              ))}
            </ul>
            <ListEnd none={list.none} next={list.next} onMore={list.showMore} />
          </section>
        )}
      </DialogBody>
      <DialogFooter>
        {folder && run.personal !== null && (
          <Button
            variant="outline"
            onClick={() => {
              onClose()
              void navigate(spaceUrls(run.personal!).folder(folder))
            }}
          >
            {tcp.open}
          </Button>
        )}
        <Button onClick={onClose}>{tcp.close}</Button>
      </DialogFooter>
    </>
  )
}
