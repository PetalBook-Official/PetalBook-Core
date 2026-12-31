import { useEffect, useMemo, useRef, useState } from 'react'
import { dropTemplateDraft, TEMPLATE_KEYS, readTemplateDraft, writeTemplateDraft } from '@/lib/templateDrafts'
import { Plus, Save, Trash2 } from 'lucide-react'
import { ApiError } from '@/api/client'
import {
  errorMessage,
  useDeleteTemplate,
  useSaveTemplate,
  useSession,
  useSpaceId,
  useSetFolderTemplate,
  useSetQuickNoteTemplate,
  useTemplate,
  useTemplates,
  useTree,
  useTypes,
} from '@/api/hooks'
import type { PageMeta, PageTemplate, PutTemplateInput, TemplateDefaults } from '@/api/types'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { useRefusal, useToldByToast } from '@/components/layout/useSpaceState'
import { useOwnToast } from '@/lib/ownToast'
import {
  draftOf,
  FORM_KEYS,
  metaOf,
  otherKeys,
  tagList,
  templateLabel,
  templateNameProblem,
  type HeaderDraft,
} from '@/lib/templates'
import { templateMessage } from '@/lib/templateErrors'
import { tt } from '@/i18n/templates'
import { SettingsNote, SettingsSection } from './SettingsParts'
import { CARD_EDGE, SECTION_STACK } from '@/lib/density'
import { Reveal, Rows } from '@/components/ui/motion'

// The templates of the space: pages that new pages start from, and the default template of folders and of quick
// notes. Everyone who can read the space sees them; making, changing and deleting them and setting the defaults is
// for those who may manage it. The code is a chunk of its own, loaded when this section is opened.
export default function TemplatesPanel({ canManage }: { canManage: boolean }) {
  const templates = useTemplates()
  // The template being edited, or `new`.
  const [open, setOpen] = useState<string | 'new' | null>(null)
  // One just made: its form closes, and its row opens once it is in the list, unless another was opened.
  const [made, setMade] = useState<string | null>(null)
  if (made !== null && templates.data?.templates.some((x) => x.name === made)) {
    setMade(null)
    if (open === null) setOpen(made)
  }

  if (templates.isPending) return <SectionSkeleton />
  if (templates.isError)
    return (
      <ErrorState error={templates.error} message={tt.settings.loadFailed} onRetry={() => void templates.refetch()} />
    )
  const { templates: list, defaults } = templates.data
  const foldersOf = (name: string) => Object.values(defaults.folders).filter((x) => x === name).length
  const names = list.map((x) => x.name)

  return (
    <div className={`flex flex-col ${SECTION_STACK}`}>
      <SettingsSection
        title={tt.settings.title}
        // Who may only look is told why in view.
        description={canManage ? undefined : tt.settings.helpReadOnly}
        help={
          canManage ? (
            <div className="grid gap-2">
              <p>{tt.settings.help}</p>
              <p>{tt.settings.variablesHelp}</p>
            </div>
          ) : undefined
        }
      >
        <Reveal open={list.length === 0 && open !== 'new'}>
          <SettingsNote>{tt.settings.none}</SettingsNote>
        </Reveal>
        <Rows className="grid gap-2 empty:hidden">
          {list.map((tpl) => {
            const folders = foldersOf(tpl.name)
            return (
              <li key={tpl.name} data-template={tpl.name} className="rounded-lg border">
                <button
                  type="button"
                  aria-expanded={open === tpl.name}
                  onClick={() => setOpen(open === tpl.name ? null : tpl.name)}
                  className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{tpl.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {typeof tpl.meta?.title === 'string' ? tpl.meta.title : ''}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-wrap justify-end gap-x-2 text-xs text-muted-foreground">
                    {defaults.quickNote === tpl.name && <span>{tt.settings.quickBadge}</span>}
                    {folders > 0 && <span>{tt.settings.folderBadge(folders)}</span>}
                  </span>
                </button>
                <Reveal open={open === tpl.name} edge>
                  {open === tpl.name && (
                    <div className="border-t p-3">
                      {/* Not keyed by the rev: a save, theirs or ours, must not start the form over. */}
                      <OneTemplate
                        template={tpl}
                        others={names}
                        defaults={defaults}
                        canManage={canManage}
                        // Only itself: a deletion answered late leaves what has been opened since.
                        onClose={() => setOpen((now) => (now === tpl.name ? null : now))}
                      />
                    </div>
                  )}
                </Reveal>
              </li>
            )
          })}
        </Rows>
        <Reveal open={open === 'new'}>
          {open === 'new' && (
            <div className={`rounded-lg border p-3 ${CARD_EDGE}`} data-template="new">
              <TemplateEditor
                template={null}
                body=""
                others={names}
                defaults={defaults}
                onClose={() => setOpen(null)}
                onCreated={(name) => {
                  // Only the new form closes: this one may be on its way out, with another entry opened since.
                  setOpen((now) => (now === 'new' ? null : now))
                  setMade(name)
                }}
              />
            </div>
          )}
        </Reveal>
        {canManage && open !== 'new' && (
          <div className="pb-fade">
            <Button variant="outline" size="sm" onClick={() => setOpen('new')}>
              <Plus />
              {tt.settings.newTemplate}
            </Button>
          </div>
        )}
      </SettingsSection>
      <DefaultsSection templates={list} defaults={defaults} canManage={canManage} />
    </div>
  )
}

// --- one template: read with its body first -----------------------------------------------

function OneTemplate({
  template,
  others,
  defaults,
  canManage,
  onClose,
}: {
  template: PageTemplate
  others: string[]
  defaults: TemplateDefaults
  canManage: boolean
  onClose: () => void
}) {
  // The list leaves the body out; it is read when the template is opened.
  const one = useTemplate(template.name)
  if (one.isPending) return <SectionSkeleton />
  // A failed read again (after a conflict) leaves the form as it is: what was typed is not thrown away.
  if (one.isError && !one.data)
    return <ErrorState error={one.error} message={tt.settings.loadOne} onRetry={() => void one.refetch()} />
  if (!canManage) return <TemplateView template={one.data} />
  // Not keyed by the rev: when the server has another version, the editor shows it beside what was typed.
  return (
    <TemplateEditor
      template={one.data}
      body={one.data.body ?? ''}
      others={others}
      defaults={defaults}
      onClose={onClose}
    />
  )
}

// What someone who may not manage sees: the header and the body, as text.
function TemplateView({ template }: { template: PageTemplate }) {
  const d = draftOf(template.meta)
  const rows: [string, string][] = [
    [tt.settings.pageTitle, d.title],
    [tt.settings.subtitle, d.subtitle],
    [tt.settings.pageType, d.type],
    [tt.settings.tags, d.tags],
  ]
  return (
    <div className="grid gap-2 text-sm">
      <dl className="grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1">
        {rows
          .filter(([, v]) => v !== '')
          .map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="break-words">{v}</dd>
            </div>
          ))}
      </dl>
      <h4 className="text-xs font-medium text-muted-foreground">{tt.settings.view}</h4>
      <pre className="max-h-72 overflow-auto rounded-md bg-muted/40 p-2.5 font-mono text-xs whitespace-pre-wrap">
        {template.body ? template.body : tt.settings.emptyBody}
      </pre>
    </div>
  )
}

// --- delete -------------------------------------------------------------------------------------

function DeleteTemplate({
  template,
  defaults,
  onGone,
}: {
  template: PageTemplate
  defaults: TemplateDefaults
  onGone: () => void
}) {
  const toast = useOwnToast()
  const del = useDeleteTemplate()
  const [asking, setAsking] = useState(false)
  const folders = Object.values(defaults.folders).filter((x) => x === template.name).length
  return (
    <>
      <Button type="button" variant="outline" size="sm" className="text-destructive" onClick={() => setAsking(true)}>
        <Trash2 />
        {tt.settings.delete}
      </Button>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tt.settings.deleteTitle(template.name)}</AlertDialogTitle>
            <AlertDialogDescription>
              {tt.settings.deleteHelp(folders, defaults.quickNote === template.name)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tt.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              busy={del.isPending && tt.settings.deleteConfirm}
              onClick={() =>
                void del.mutateAsync({ name: template.name, baseRev: template.rev }).then(
                  () => {
                    toast.success(tt.settings.deleted)
                    onGone()
                  },
                  (e) =>
                    toast.error(
                      e instanceof ApiError && e.code === 'conflict'
                        ? tt.settings.deleteChanged
                        : templateMessage(e, errorMessage(e, tt.settings.deleteFailed)),
                    ),
                )
              }
            >
              {tt.settings.deleteConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

// --- the editor of one template --------------------------------------------------------------

const nameText = {
  empty: tt.settings.nameEmpty,
  long: tt.settings.nameLong,
  chars: tt.settings.nameChars,
  reserved: tt.settings.nameReserved,
  exists: tt.settings.nameExists,
}

// My version as text, for the clipboard.
function textOf(meta: PageMeta, body: string): string {
  const head = Object.keys(meta).length > 0 ? `${JSON.stringify(meta, null, 2)}\n\n` : ''
  return head + body
}

function TemplateEditor({
  template,
  body: savedBody,
  others,
  defaults,
  onClose,
  onCreated,
}: {
  // The template as the server has it now; null for a new one. It can move on while the form is open.
  template: PageTemplate | null
  body: string
  others: string[]
  defaults: TemplateDefaults
  onClose: () => void
  onCreated?: (name: string) => void
}) {
  const toast = useOwnToast()
  const save = useSaveTemplate()
  const types = useTypes()
  const space = useSpaceId()
  const userId = useSession().data?.user?.id ?? 'local'
  const isNew = template === null
  const draftKey = isNew ? '' : `${TEMPLATE_KEYS}${[userId, space, template.name].map(encodeURIComponent).join('/')}`
  // What was typed on a version the server has left, kept from before a reload.
  const [kept] = useState(() => (isNew ? null : readTemplateDraft(draftKey)))
  const [name, setName] = useState('')
  // The version the form was opened on (or last saved, or taken): what "changed" and the rev of a save are made from.
  const [base, setBase] = useState(
    () => kept?.base ?? { rev: template?.rev ?? '', meta: template?.meta ?? {}, body: savedBody },
  )
  const [header, setHeader] = useState<HeaderDraft>(() => kept?.header ?? draftOf(template?.meta))
  const [body, setBody] = useState(kept?.body ?? savedBody)
  const [error, setError, told] = useRefusal()
  const { gone } = useToldByToast()
  // A save was refused because the template changed meanwhile (or the text comes back from such a refusal).
  const [conflict, setConflict] = useState(kept !== null && template !== null && template.rev !== kept.base.rev)

  const [keptHere, setKeptHere] = useState(true)

  const before = useMemo(() => JSON.stringify([metaOf(base.meta, draftOf(base.meta)), base.body]), [base])
  const meta = metaOf(base.meta, header)
  const dirty = isNew || JSON.stringify([meta, body]) !== before
  const nameProblem = isNew ? templateNameProblem(name.trim(), others) : null
  const invalid = isNew && nameProblem !== null
  const set = (patch: Partial<HeaderDraft>) => setHeader((h) => ({ ...h, ...patch }))
  const typeList = (types.data?.types ?? []).filter((x) => !x.error)
  const extra = otherKeys(base.meta).length
  // The server's version when it is not the one the form is on.
  const theirs = template !== null && template.rev !== base.rev ? template : null

  const adopt = (t: PageTemplate) => {
    setBase({ rev: t.rev, meta: t.meta, body: t.body ?? '' })
    setHeader(draftOf(t.meta))
    setBody(t.body ?? '')
    setConflict(false)
    setError('')
    if (draftKey !== '') dropTemplateDraft(draftKey)
  }

  // Someone else's save while nothing was typed: the form takes it. While something was typed it is kept, and the
  // save says so with a conflict.
  if (theirs !== null && !conflict && !dirty) adopt(theirs)

  // While a conflict is open the text is kept in this browser, so a reload does not lose it.
  useEffect(() => {
    // Whether the browser took it is known only by writing.
    if (!conflict || draftKey === '') return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setKeptHere(writeTemplateDraft(draftKey, { base, header, body, savedAt: Date.now() }))
  }, [conflict, draftKey, base, header, body])

  const submit = async (overwrite = false) => {
    if (invalid || save.isPending) return
    setError('')
    // From the rev the form was opened at: someone else's change in between is a 409, not lost. Overwriting is
    // made from the rev of their version, which the person has seen.
    const baseRev = overwrite && theirs !== null ? theirs.rev : base.rev
    const input: PutTemplateInput = { baseRev, meta, body }
    try {
      const saved = await save.mutateAsync({ name: isNew ? name.trim() : template.name, input })
      toast.success(tt.settings.saved)
      // A form that has gone opens and closes nothing: another new one may be open by now.
      if (isNew && !gone.current) onCreated?.(saved.name)
      else adopt(saved)
    } catch (e) {
      // A conflict sets no words in the form, so it is told of here.
      if (told(e)) return
      if (e instanceof ApiError && e.code === 'conflict') {
        // The template is read again by the hook; the form keeps what was typed, and shows their version beside it.
        if (isNew) setError(tt.settings.nameExists)
        else setConflict(true)
      } else setError(templateMessage(e, errorMessage(e, tt.settings.saveFailed)))
    }
  }

  const copyMine = async () => {
    try {
      await navigator.clipboard.writeText(textOf(meta, body))
      toast.success(tt.settings.conflict.copied)
    } catch {
      toast.error(tt.settings.conflict.copyFailed)
    }
  }

  const cancel = () => {
    if (draftKey !== '') dropTemplateDraft(draftKey)
    onClose()
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <div className="grid gap-1.5">
        <Label htmlFor="template-name">{tt.settings.name}</Label>
        {isNew ? (
          <Input
            id="template-name"
            autoFocus
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={nameProblem !== null && name !== '' ? true : undefined}
            aria-describedby="template-name-help"
          />
        ) : (
          <Input
            id="template-name"
            readOnly
            value={template.name}
            className="font-mono"
            aria-describedby="template-name-help"
          />
        )}
        <p
          id="template-name-help"
          className={`text-xs ${nameProblem && name !== '' ? 'text-destructive' : 'text-muted-foreground'}`}
        >
          {nameProblem && name !== '' ? nameText[nameProblem] : tt.settings.nameHelp}
        </p>
      </div>
      <div className="grid items-start gap-3 @xl:grid-cols-2">
        <div className="grid content-start gap-1.5">
          <Label htmlFor="template-title">{tt.settings.pageTitle}</Label>
          <Input
            id="template-title"
            autoComplete="off"
            value={header.title}
            onChange={(e) => set({ title: e.target.value })}
          />
          <p className="text-xs text-muted-foreground">{tt.settings.pageTitleHelp}</p>
        </div>
        <div className="grid content-start gap-1.5">
          <Label htmlFor="template-subtitle">{tt.settings.subtitle}</Label>
          <Input
            id="template-subtitle"
            autoComplete="off"
            value={header.subtitle}
            onChange={(e) => set({ subtitle: e.target.value })}
          />
        </div>
        <div className="grid content-start gap-1.5">
          <Label htmlFor="template-type">{tt.settings.pageType}</Label>
          <NativeSelect id="template-type" value={header.type} onChange={(e) => set({ type: e.target.value })}>
            <option value="">{tt.settings.noType}</option>
            {/* A type the template names that the space no longer has stays selectable, so saving does not drop it. */}
            {header.type !== '' && !typeList.some((x) => x.name === header.type) && (
              <option value={header.type}>{header.type}</option>
            )}
            {typeList.map((x) => (
              <option key={x.name} value={x.name}>
                {x.title || x.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid content-start gap-1.5">
          <Label htmlFor="template-tags">{tt.settings.tags}</Label>
          <Input
            id="template-tags"
            autoComplete="off"
            value={header.tags}
            onChange={(e) => set({ tags: e.target.value })}
            aria-describedby="template-tags-help"
          />
          <p id="template-tags-help" className="text-xs text-muted-foreground">
            {tagList(header.tags).length > 0 ? tagList(header.tags).join(' · ') : tt.settings.tagsHelp}
          </p>
        </div>
      </div>
      {extra > 0 && <p className="text-xs text-muted-foreground">{tt.settings.otherFields(extra)}</p>}
      <div className="grid gap-1.5">
        <Label htmlFor="template-body">{tt.settings.body}</Label>
        <Textarea
          id="template-body"
          rows={10}
          value={body}
          spellCheck={false}
          className="font-mono text-xs"
          onChange={(e) => setBody(e.target.value)}
          aria-describedby="template-body-help"
        />
        <p id="template-body-help" className="text-xs text-muted-foreground">
          {tt.settings.bodyHelp} {tt.settings.variablesHelp}
        </p>
      </div>
      <Reveal open={!!error}>
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      </Reveal>
      <Reveal open={conflict && !isNew}>
        <ConflictPanel
          mine={base}
          theirs={theirs}
          keptHere={keptHere}
          busy={save.isPending}
          onUseTheirs={() => theirs !== null && adopt(theirs)}
          onOverwrite={() => void submit(true)}
          onCopy={() => void copyMine()}
        />
      </Reveal>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>{template && <DeleteTemplate template={template} defaults={defaults} onGone={onClose} />}</div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={cancel}>
            {isNew || dirty ? tt.cancel : tt.close}
          </Button>
          <Button
            type="submit"
            busy={save.isPending && !conflict && (isNew ? tt.settings.create : tt.settings.save)}
            disabled={!dirty || invalid || save.isPending || conflict}
          >
            <Save aria-hidden="true" />
            {isNew ? tt.settings.create : tt.settings.save}
          </Button>
        </div>
      </div>
    </form>
  )
}

// The other version beside what was typed: the fields it changed since the version the form was opened on, and
// what the person can do about it.
function ConflictPanel({
  mine,
  theirs,
  keptHere,
  busy,
  onUseTheirs,
  onOverwrite,
  onCopy,
}: {
  mine: { meta: PageMeta; body: string }
  theirs: PageTemplate | null
  // Whether this browser holds what was typed.
  keptHere: boolean
  busy: boolean
  onUseTheirs: () => void
  onOverwrite: () => void
  onCopy: () => void
}) {
  const c = tt.settings.conflict
  const was = draftOf(mine.meta)
  const now = theirs ? draftOf(theirs.meta) : was
  const rows: [string, string, boolean][] = [
    [tt.settings.pageTitle, now.title, now.title !== was.title],
    [tt.settings.subtitle, now.subtitle, now.subtitle !== was.subtitle],
    [tt.settings.pageType, now.type, now.type !== was.type],
    [tt.settings.tags, now.tags, now.tags !== was.tags],
  ]
  const otherChanged = theirs
    ? JSON.stringify(Object.entries(theirs.meta).filter(([k]) => !(FORM_KEYS as readonly string[]).includes(k))) !==
      JSON.stringify(Object.entries(mine.meta).filter(([k]) => !(FORM_KEYS as readonly string[]).includes(k)))
    : false
  const bodyChanged = theirs !== null && (theirs.body ?? '') !== mine.body
  return (
    <section
      role="region"
      aria-label={c.title}
      data-conflict
      className={`grid gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3 ${CARD_EDGE}`}
    >
      <div className="grid gap-1">
        <h4 className="text-sm font-medium text-destructive">{c.title}</h4>
        <p className="text-xs text-muted-foreground">{c.help}</p>
        <Reveal open={!keptHere}>
          <p role="alert" className="text-xs text-destructive">
            {c.notKept}
          </p>
        </Reveal>
      </div>
      {theirs === null ? (
        <p className="text-xs text-muted-foreground">{c.reading}</p>
      ) : (
        <div className={`grid min-w-0 gap-2 rounded-md border bg-background p-2.5 text-sm ${CARD_EDGE}`}>
          <h5 className="text-xs font-medium text-muted-foreground">{c.theirs}</h5>
          <dl className="grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1">
            {rows.map(([k, v, changed]) => (
              <div key={k} className="contents">
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="min-w-0 break-words">
                  {v === '' ? <span className="text-muted-foreground">{c.noValue}</span> : v}
                  {changed && <span className="ml-2 text-xs text-destructive">{c.changed}</span>}
                </dd>
              </div>
            ))}
            {otherChanged && (
              <div className="contents">
                <dt className="text-xs text-muted-foreground">{tt.settings.view}</dt>
                <dd className="text-xs text-destructive">
                  {c.otherFields(otherKeys(theirs.meta).length)} · {c.changed}
                </dd>
              </div>
            )}
          </dl>
          <div className="text-xs text-muted-foreground">
            {tt.settings.body}
            {bodyChanged && <span className="ml-2 text-destructive">{c.changed}</span>}
          </div>
          <pre className="max-h-48 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap break-words">
            {theirs.body ? theirs.body : tt.settings.emptyBody}
          </pre>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={theirs === null || busy}
          onClick={onUseTheirs}
          title={c.useTheirsHint}
        >
          {c.useTheirs}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={onCopy}>
          {c.copyMine}
        </Button>
        <Button
          type="button"
          size="sm"
          busy={busy && c.overwrite}
          disabled={theirs === null}
          onClick={onOverwrite}
          title={c.overwriteHint}
        >
          {c.overwrite}
        </Button>
      </div>
    </section>
  )
}

// --- the default templates ---------------------------------------------------------------------

function DefaultsSection({
  templates,
  defaults,
  canManage,
}: {
  templates: PageTemplate[]
  defaults: TemplateDefaults
  canManage: boolean
}) {
  const toast = useOwnToast()
  const setFolder = useSetFolderTemplate()
  const setQuick = useSetQuickNoteTemplate()
  const tree = useTree()
  const [folder, setPickedFolder] = useState('')
  const [template, setPickedTemplate] = useState('')
  // The row that sets a folder's default is put away until asked for.
  const [adding, setAdding] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const folders = Object.entries(defaults.folders).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  // The root has no default: only a folder can.
  const choices = (tree.data?.folders ?? []).map((f) => f.path).filter((p) => p !== '')
  const titleOf = (name: string) => templates.find((x) => x.name === name)?.name ?? name

  const fail = (e: unknown) => toast.error(templateMessage(e, errorMessage(e, tt.defaults.failed)))

  return (
    <SettingsSection title={tt.defaults.title} help={tt.defaults.help}>
      <div className="grid gap-1.5">
        <Label htmlFor="template-quick">{tt.defaults.quick}</Label>
        <NativeSelect
          id="template-quick"
          value={defaults.quickNote}
          disabled={!canManage || setQuick.isPending}
          onChange={(e) => {
            const to = e.target.value
            void setQuick
              .mutateAsync(to)
              .then(() => toast.success(to === '' ? tt.defaults.removed : tt.defaults.saved), fail)
          }}
        >
          <option value="">{tt.defaults.none}</option>
          {templates.map((x) => (
            <option key={x.name} value={x.name}>
              {templateLabel(x)}
            </option>
          ))}
        </NativeSelect>
      </div>
      {folders.length === 0 ? (
        // With no template there is nothing to set, and nothing to say about it.
        templates.length > 0 && <SettingsNote>{tt.defaults.noFolders}</SettingsNote>
      ) : (
        <ul className="divide-y divide-border/60 rounded-lg border">
          {folders.map(([path, name]) => (
            <li
              key={path}
              data-default={path}
              className={`flex items-center justify-between gap-3 px-3 py-2 ${CARD_EDGE}`}
            >
              <span className="min-w-0 truncate text-sm">
                <span className="font-mono">{path}</span>
                <span className="mx-2 text-muted-foreground">→</span>
                <span>{titleOf(name)}</span>
              </span>
              {canManage && (
                <Button
                  variant="ghost"
                  size="sm"
                  busy={
                    setFolder.isPending &&
                    setFolder.variables.folder === path &&
                    !setFolder.variables.template &&
                    tt.defaults.remove
                  }
                  disabled={setFolder.isPending}
                  aria-label={tt.defaults.removeOf(path)}
                  onClick={() => void setFolder.mutateAsync({ folder: path, template: '' }).catch(fail)}
                >
                  <Trash2 aria-hidden="true" />
                  {tt.defaults.remove}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && templates.length > 0 && (
        <>
          <div className="pb-fade">
            <Button
              ref={opener}
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={adding}
              onClick={() => setAdding((a) => !a)}
            >
              <Plus aria-hidden="true" />
              {tt.defaults.addFolder}
            </Button>
          </div>
          <Reveal open={adding}>
            {adding && (
              <form
                className="grid items-start gap-2 @xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (folder === '' || template === '') return
                  void setFolder.mutateAsync({ folder, template }).then(() => {
                    toast.success(tt.defaults.saved)
                    setPickedFolder('')
                    setPickedTemplate('')
                    setAdding(false)
                    // The row and its button are going away.
                    opener.current?.focus()
                  }, fail)
                }}
              >
                <NativeSelect
                  aria-label={tt.defaults.folder}
                  value={folder}
                  onChange={(e) => setPickedFolder(e.target.value)}
                >
                  <option value="">{tt.defaults.pickFolder}</option>
                  {choices.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </NativeSelect>
                <NativeSelect
                  aria-label={tt.defaults.template}
                  value={template}
                  onChange={(e) => setPickedTemplate(e.target.value)}
                >
                  <option value="">{tt.defaults.pickTemplate}</option>
                  {templates.map((x) => (
                    <option key={x.name} value={x.name}>
                      {templateLabel(x)}
                    </option>
                  ))}
                </NativeSelect>
                <Button
                  type="submit"
                  variant="outline"
                  className="justify-self-end"
                  busy={setFolder.isPending && !!setFolder.variables.template && tt.defaults.setFolder}
                  disabled={folder === '' || template === '' || setFolder.isPending}
                >
                  {tt.defaults.setFolder}
                </Button>
              </form>
            )}
          </Reveal>
        </>
      )}
    </SettingsSection>
  )
}
