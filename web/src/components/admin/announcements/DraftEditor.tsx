// Writing an announcement, on one page: its level, the bar and the text as people will see them, written in place, and
// beside them (on a narrow screen: rows that open sheets) who sees it, the bar and the language. It saves by itself.
import { useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { ChevronDown, ChevronRight, CloudAlert, CloudCheck, CloudUpload, Send } from 'lucide-react'
import { toast } from 'sonner'
import {
  announcementKeys,
  useShowMe,
  type AdminAnnouncement,
  type AnnouncementColor,
  type AnnouncementKind,
  type AnnouncementText,
} from '@/api/announcements'
import { barOf, colorOf, daysOfKind, GENERAL_COLORS, LOOK } from '@/components/announcements/levels'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { Button } from '@/components/ui/button'
import { Reveal, Swap } from '@/components/ui/motion'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Segmented } from '@/components/ui/segmented'
import { Switch } from '@/components/ui/switch'
import { AutoTextarea } from '@/components/editor/AutoTextarea'
import { languages } from '@/i18n'
import { tan } from '@/i18n/announcements'
import { motionOk } from '@/lib/motion'
import { useIsMobile } from '@/hooks/use-mobile'
import { AdminPage } from '../AdminPage'
import { RowActionsMenu } from '../RowActionsMenu'
import { useAdminPaths } from '../TenantScope'
import { useAnnouncementActions } from './actions'
import { BarLook } from './BarLook'
import { languageName } from './conditions'
import { useDraft, type DraftState, type Form } from './draftSaver'
import { LanguageSelect } from './LanguageSelect'
import { LevelChoice } from './LevelChoice'
import { NoticeEditor } from './NoticeEditor'
import { PickOrType } from './PickOrType'
import { blanksOf, problemsOf, problemWords, SendDialog } from './SendDialog'
import { PeopleCount, WhoSees } from './WhoSees'

const te = tan.editor
export const TITLE_MAX = 80
export const BODY_MAX = 5000
const DAYS = [1, 3, 7, 14, 30, 90]
const daysOk = (s: string) => /^\d{1,2}$/.test(s) && Number(s) >= 1 && Number(s) <= 90
const NONE: AnnouncementText = { title: '', body: '' }

// Room for the settings beside the text.
const WIDE = '(min-width: 1100px)'
function useWide() {
  return useSyncExternalStore(
    (changed) => {
      const list = window.matchMedia(WIDE)
      list.addEventListener('change', changed)
      return () => list.removeEventListener('change', changed)
    },
    () => window.matchMedia(WIDE).matches,
    () => false,
  )
}

// One message at a time of a draft that is not saved.
const NOT_SAVED = 'announcement-not-saved'

type Sheet = 'who' | 'bar' | 'lang'

export function DraftEditor({ loaded, back }: { loaded: AdminAnnouncement; back: ReactNode }) {
  const { base, form, status, version, saver } = useDraft(loaded)
  const [at, setAt] = useState(() =>
    loaded.texts[loaded.lang] || languages.some((l) => l.code === loaded.lang) ? loaded.lang : languages[0].code,
  )
  const [sending, setSending] = useState<AdminAnnouncement | null>(null)
  const [preparing, setPreparing] = useState<'send' | 'show' | null>(null)
  // What is shown is the version somebody else saved.
  const [adopted, setAdopted] = useState(false)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const wide = useWide()
  const narrow = useIsMobile()
  const showMe = useShowMe()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { path } = useAdminPaths()
  const actions = useAnnouncementActions(() => void navigate(`${path('announcements')}?state=draft`))

  const codes = useMemo(
    () => [...new Set([...languages.map((l) => l.code as string), ...Object.keys(form.texts)])],
    [form.texts],
  )
  const text = form.texts[at] ?? NONE
  const missing = (code: string) => !form.texts[code]?.title.trim() || !form.texts[code]?.body.trim()
  // It has a title or a body and not both, which keeps it from being sent.
  const partly = (code: string) => missing(code) && !!(form.texts[code]?.title || form.texts[code]?.body)
  const edit = (change: (f: Form) => Form) => {
    setAdopted(false)
    saver.edit(change)
  }
  const write = (patch: Partial<AnnouncementText>) =>
    edit((f) => ({ ...f, texts: { ...f.texts, [at]: { ...(f.texts[at] ?? NONE), ...patch } } }))
  const level = (kind: AnnouncementKind) =>
    kind !== form.kind &&
    edit((f) => ({
      ...f,
      kind,
      color: colorOf(kind),
      bar: kind === 'urgent' || (f.own.bar ?? barOf(kind)),
      days: f.own.days ?? daysOfKind(kind),
    }))
  const urgent = form.kind === 'urgent'
  const bar = urgent || form.bar

  const failed = (e: unknown, words: string) => void toast.error(e instanceof Error ? e.message : words)
  const theirs = async () => {
    try {
      await saver.load()
      setAdopted(true)
    } catch (e) {
      failed(e, te.loadFailed)
    }
  }
  const mine = () => void saver.overwrite().catch((e: unknown) => failed(e, te.saveFailed))
  const conflict = useRef<HTMLDivElement>(null)
  // The draft as it is saved, after what is still to save. Where it cannot be saved that is said here: the state of the
  // saves stands at the top of the page, which may be out of sight.
  const ready = async (what: 'send' | 'show', then: () => Promise<void>) => {
    setPreparing(what)
    const draft = await saver.flush()
    setPreparing(null)
    if (draft) toast.dismiss(NOT_SAVED)
    else if (saver.get().status === 'conflict') {
      toast.error(te.chooseFirst, { id: NOT_SAVED })
      conflict.current?.scrollIntoView({ block: 'center', behavior: motionOk() ? 'smooth' : 'auto' })
    } else if (saver.gone) toast.error(te.gone, { id: NOT_SAVED })
    else toast.error(te.notSaved, { id: NOT_SAVED, action: { label: te.retry, onClick: () => void then() } })
    return draft
  }
  const send = async () => {
    const draft = await ready('send', send)
    if (draft) setSending(draft)
  }
  const show = async () => {
    const draft = await ready('show', show)
    if (!draft) return
    const said = (list: Parameters<typeof problemWords>[0][]) =>
      toast.error(tan.preview.problems, { description: list.map(problemWords).join('\n') })
    const blanks = blanksOf(draft)
    if (blanks.length) return void said(blanks)
    try {
      await showMe.mutateAsync({ id: draft.id, rev: draft.rev, lang: missing(at) ? undefined : at })
      toast.success(te.shownToMe)
    } catch (e) {
      const problems = problemsOf(e)
      if (problems) said(problems)
      else failed(e, te.showMeFailed)
    }
  }

  const buttons = (
    <>
      <Button
        type="button"
        variant="outline"
        data-slot="announcement-show-me"
        busy={preparing === 'show' || showMe.isPending}
        onClick={() => void show()}
      >
        {te.showMe}
      </Button>
      <Button type="button" data-slot="announcement-send-open" busy={preparing === 'send'} onClick={() => void send()}>
        <Send aria-hidden="true" />
        {te.send}
      </Button>
    </>
  )
  const keep = `announcement:${base.id}`
  const who = (
    <WhoSees keep={keep} conditions={form.conditions} onChange={(conditions) => edit((f) => ({ ...f, conditions }))} />
  )
  const barSettings = <BarSettings keep={keep} form={form} edit={edit} />
  const written = codes.filter((c) => !missing(c))
  // Those that keep it from being sent.
  const incomplete = codes.filter((c) => partly(c) || (c === form.lang && missing(c)))
  const languageNote = (
    <Swap on={`${form.lang} ${written.join()} ${incomplete.join()}`}>
      <span className="block text-xs/5 text-muted-foreground" data-slot="announcement-fallback">
        {incomplete.length
          ? te.incomplete(incomplete.map(languageName).join(tan.who.joinPlatforms))
          : written.length === codes.length
            ? te.allWritten
            : te.fallback(codes.filter(missing).map(languageName).join(tan.who.joinPlatforms), languageName(form.lang))}
      </span>
    </Swap>
  )
  const language = (
    <LanguageSelect
      value={at}
      onChange={setAt}
      codes={codes}
      standard={form.lang}
      lacks={(c) => (partly(c) ? te.partly : missing(c) ? te.missing : '')}
      onDefault={() => edit((f) => ({ ...f, lang: at }))}
    />
  )
  const people = <PeopleCount conditions={form.conditions} />
  const sheets: Record<Sheet, { title: string; body: ReactNode }> = {
    who: { title: tan.who.title, body: who },
    bar: { title: te.bar, body: barSettings },
    lang: { title: te.language, body: <LanguageSheet language={language} note={languageNote} /> },
  }

  return (
    <AdminPage
      contentKey={base.id}
      back={back}
      title={te.back}
      actions={
        <>
          <SaveState status={status} onRetry={() => void saver.flush()} />
          {!narrow && buttons}
          <RowActionsMenu label={te.more} actions={actions.of(base)} />
        </>
      }
    >
      <div className="grid min-w-0">
        <Reveal open={status === 'conflict' || adopted}>
          <div
            ref={conflict}
            role="alert"
            data-slot="announcement-conflict"
            className="mb-4 flex min-w-0 flex-wrap items-center gap-3 rounded-lg bg-warning-soft p-3 text-sm text-warning-text"
          >
            <p className="min-w-0 flex-1 basis-56">{adopted ? te.changedElsewhere : te.conflict}</p>
            {!adopted && (
              <span className="flex flex-wrap gap-3">
                <Button type="button" variant="outline" className="text-foreground" onClick={() => void theirs()}>
                  {te.takeTheirs}
                </Button>
                <Button type="button" variant="outline" className="text-foreground" onClick={mine}>
                  {te.keepMine}
                </Button>
              </span>
            )}
          </div>
        </Reveal>
        <div className={`grid min-w-0 items-start gap-6 ${wide ? 'grid-cols-[minmax(0,1fr)_22rem]' : ''}`}>
          <section className="grid min-w-0 gap-4" aria-label={te.text}>
            <LevelChoice value={form.kind} onChange={level} />
            <div className="min-w-0 overflow-hidden rounded-xl bg-background ring-1 ring-foreground/10 focus-within:ring-foreground/20 dark:bg-card">
              <Reveal open={bar} edge>
                <BarLook kind={form.kind} color={form.color} title={text.title} lang={at} />
              </Reveal>
              <div className="grid min-w-0 gap-3 p-4 sm:p-5">
                <div className="flex min-w-0 items-baseline gap-3">
                  <div lang={at} className="min-w-0 flex-1">
                    <AutoTextarea
                      key={`${at} ${version}`}
                      label={te.title}
                      placeholder={te.title}
                      value={text.title}
                      onChange={(title) => write({ title })}
                      onEnter={() => document.querySelector<HTMLElement>('[data-slot="announcement-body"]')?.focus()}
                      className="text-xl/8 font-semibold placeholder:text-muted-foreground"
                    />
                  </div>
                  <Count n={[...text.title].length} max={TITLE_MAX} />
                </div>
                <NoticeEditor
                  key={`${at} ${version} body`}
                  body={text.body}
                  lang={at}
                  onChange={(body) => write({ body })}
                />
                <Reveal open={[...text.body].length > BODY_MAX * 0.9}>
                  <div className="flex justify-end">
                    <Count n={[...text.body].length} max={BODY_MAX} />
                  </div>
                </Reveal>
              </div>
            </div>
            {wide && <p className="text-xs text-muted-foreground">{bar ? te.hint : te.hintNoBar}</p>}
          </section>
          {wide ? (
            <aside className="sticky top-[calc(var(--topbar-h)+1rem)] grid min-w-0 gap-3.5">
              <Card title={tan.who.title} end={<span className="font-medium">{people}</span>}>
                {who}
              </Card>
              <Card title={te.bar} end={!urgent && <BarSwitch form={form} edit={edit} />}>
                <BarSettings keep={keep} form={form} edit={edit} headless />
              </Card>
              <Card title={te.language} end={language}>
                {languageNote}
              </Card>
            </aside>
          ) : (
            <div className="grid min-w-0 rounded-xl bg-muted/50 p-1">
              <SheetRow slot="who" title={tan.who.title} value={people} onOpen={setSheet} />
              <SheetRow slot="bar" title={te.bar} value={bar ? te.days(form.days) : te.barOff} onOpen={setSheet} />
              <SheetRow slot="lang" title={te.language} value={languageName(at)} onOpen={setSheet} />
            </div>
          )}
        </div>
        {narrow && (
          <div
            data-slot="announcement-foot"
            className="sticky bottom-(--bottom-inset) z-20 -mx-4 mt-4 flex justify-end gap-3 bg-background px-4 py-3"
          >
            {buttons}
          </div>
        )}
      </div>
      {(Object.keys(sheets) as Sheet[]).map((s) => (
        <ResponsiveDialog
          key={s}
          open={!wide && sheet === s}
          onOpenChange={(o) => !o && setSheet(null)}
          title={sheets[s].title}
          footer={
            <Button type="button" onClick={() => setSheet(null)}>
              {te.done}
            </Button>
          }
        >
          <div className="grid min-w-0 gap-3 py-1" data-sheet-of={s}>
            {s === 'who' && <p className="text-sm font-medium">{people}</p>}
            {sheets[s].body}
          </div>
        </ResponsiveDialog>
      ))}
      {sending && (
        <SendDialog
          draft={sending}
          onClose={() => setSending(null)}
          onSent={(sent) => {
            setSending(null)
            qc.setQueryData(announcementKeys.one(sent.id), sent)
            void qc.invalidateQueries({ queryKey: announcementKeys.lists })
            void qc.invalidateQueries({ queryKey: ['notifications'] })
            toast.success(tan.send.sent)
          }}
          onChanged={() => {
            setSending(null)
            void theirs()
          }}
        />
      )}
      {actions.asked}
    </AdminPage>
  )
}

function Count({ n, max }: { n: number; max: number }) {
  return (
    <span className={`shrink-0 text-xs tabular-nums ${n > max ? 'text-danger-text' : 'text-muted-foreground'}`}>
      {te.count(n, max)}
    </span>
  )
}

function Card({ title, end, children }: { title: string; end?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid min-w-0 gap-3 rounded-xl bg-muted/50 p-4">
      <div className="flex min-h-7 min-w-0 items-center justify-between gap-3 text-sm">
        <h2 className="shrink-0 font-medium">{title}</h2>
        {end}
      </div>
      {children}
    </section>
  )
}

function SheetRow({
  slot,
  title,
  value,
  onOpen,
}: {
  slot: Sheet
  title: string
  value: ReactNode
  onOpen: (s: Sheet) => void
}) {
  return (
    <button
      type="button"
      data-open-sheet={slot}
      aria-haspopup="dialog"
      onClick={() => onOpen(slot)}
      className="flex min-h-13 min-w-0 items-center gap-2.5 rounded-lg px-3 text-left text-sm outline-none transition-colors duration-fast hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50 active:bg-muted motion-reduce:transition-none"
    >
      <span className="shrink-0">{title}</span>
      <span className="min-w-0 flex-1 truncate text-right text-muted-foreground">{value}</span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </button>
  )
}

type Edit = (change: (f: Form) => Form) => void

function BarSwitch({ form, edit }: { form: Form; edit: Edit }) {
  return (
    <Switch
      aria-label={te.bar}
      data-slot="announcement-bar-switch"
      checked={form.bar}
      onCheckedChange={(bar) => edit((f) => ({ ...f, bar, own: { ...f.own, bar } }))}
    />
  )
}

// `headless`: the switch is in the head of the card.
function BarSettings({ keep, form, edit, headless }: { keep: string; form: Form; edit: Edit; headless?: boolean }) {
  const [open, setOpen] = useState(false)
  const urgent = form.kind === 'urgent'
  return (
    <div className="grid min-w-0" data-slot="announcement-bar-settings">
      {urgent ? (
        <p className="pb-fade pb-2 text-xs/5 text-muted-foreground">{te.barUrgent}</p>
      ) : (
        !headless && (
          <div className="flex min-h-11 items-center justify-between gap-3 text-sm">
            {te.bar}
            <BarSwitch form={form} edit={edit} />
          </div>
        )
      )}
      <Reveal open={urgent || form.bar}>
        <div className="flex min-h-9 items-center justify-between gap-3 text-sm">
          <span className="text-muted-foreground">{te.shows}</span>
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
              render={<Button variant="ghost" data-slot="announcement-days" className="-mr-2.5 font-medium" />}
            >
              {te.days(form.days)}
              <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
            </PopoverTrigger>
            <PopoverContent align="end" sideOffset={10} className="w-56 p-1.5">
              <PickOrType
                label={te.shows}
                value={String(form.days)}
                options={[...new Set([...DAYS, form.days])]
                  .sort((a, b) => a - b)
                  .map((n) => ({ value: String(n), label: te.days(n) }))}
                onPick={(v) => {
                  const days = Number(v)
                  edit((f) => ({ ...f, days, own: { ...f.own, days } }))
                  setOpen(false)
                }}
                type={te.daysOther}
                field={te.daysField}
                ok={daysOk}
                invalid={te.daysRange}
                inputMode="numeric"
                keep={`${keep}:days`}
              />
            </PopoverContent>
          </Popover>
        </div>
      </Reveal>
      <Reveal open={form.kind === 'general' && form.bar}>
        <div className="flex min-h-9 items-center justify-between gap-x-3 gap-y-1.5 text-sm max-sm:flex-wrap">
          <span className="text-muted-foreground">{te.color}</span>
          <Segmented
            label={te.color}
            value={form.color}
            onChange={(v) => edit((f) => ({ ...f, color: v as AnnouncementColor }))}
            className="w-40"
            options={GENERAL_COLORS.map((c) => ({
              value: c,
              label: te.colors[c as 'blue' | 'white'],
              icon: <span aria-hidden="true" className={`size-3.5 shrink-0 rounded-full ${LOOK[c].swatch}`} />,
            }))}
          />
        </div>
      </Reveal>
    </div>
  )
}

function LanguageSheet({ language, note }: { language: ReactNode; note: ReactNode }) {
  return (
    <>
      <div className="flex min-h-11 min-w-0 items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground">{te.text}</span>
        {language}
      </div>
      {note}
    </>
  )
}

function SaveState({ status, onRetry }: { status: DraftState['status']; onRetry: () => void }) {
  const wrong = status === 'failed' || status === 'conflict'
  const words = status === 'saved' ? te.saved : wrong ? te.unsaved : te.saving
  const Icon = status === 'saved' ? CloudCheck : wrong ? CloudAlert : CloudUpload
  return (
    <span className="flex min-w-0 items-center gap-1" data-slot="announcement-save-state" data-state={status}>
      <Swap on={words}>
        <span
          role="status"
          title={status === 'failed' ? te.saveFailed : words}
          className={`flex items-center gap-1.5 px-1 text-xs ${wrong ? 'text-danger-text' : 'text-muted-foreground'}`}
        >
          <Icon className="size-4 shrink-0" aria-hidden="true" />
          <span className={wrong ? '' : 'max-sm:sr-only'}>{words}</span>
        </span>
      </Swap>
      {status === 'failed' && (
        <Button type="button" variant="ghost" size="sm" onClick={onRetry} className="pb-fade">
          {te.retry}
        </Button>
      )}
    </span>
  )
}
