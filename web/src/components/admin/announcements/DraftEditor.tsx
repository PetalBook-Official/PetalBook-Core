// Writing a draft: the text in each language, where it shows, the preview beside it (from 1280 px) or in a dialog, saved
// by the bar the settings have, and sent by the confirmation.
import { useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { Bold, Eye, Italic, Link2, List, Send, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  announcementKeys,
  announcementsApi,
  type AdminAnnouncement,
  type AnnouncementInput,
  type AnnouncementText,
} from '@/api/announcements'
import { ApiError } from '@/api/client'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Reveal } from '@/components/ui/motion'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { languages } from '@/i18n'
import { tan } from '@/i18n/announcements'
import { RowActionsMenu } from '../RowActionsMenu'
import { AdminPage } from '../AdminPage'
import { LeaveGuard } from '../settings/draft'
import { SaveBar } from '../settings/SaveBar'
import { useAdminPaths } from '../TenantScope'
import { ConfirmAction } from './ConfirmAction'
import { languageName, LanguageSelect } from './LanguageSelect'
import { Preview } from './Preview'
import { SendDialog } from './SendDialog'

export const TITLE_MAX = 80
export const BODY_MAX = 5000
const DAYS_MAX = 90
const WIDE = '(min-width: 1280px)'
const TOOLS = [
  { id: 'bold', Icon: Bold },
  { id: 'italic', Icon: Italic },
  { id: 'link', Icon: Link2 },
  { id: 'list', Icon: List },
] as const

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

interface Form {
  bar: boolean
  days: string
  lang: string
  texts: Record<string, AnnouncementText>
}

const NONE: AnnouncementText = { title: '', body: '' }
const formOf = (a: AdminAnnouncement): Form => ({ bar: a.bar, days: String(a.barDays), lang: a.lang, texts: a.texts })
const daysOf = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : NaN)
const daysOk = (s: string) => daysOf(s) >= 1 && daysOf(s) <= DAYS_MAX

// What differs from the draft as it was loaded, field by field.
function changes(was: Form, is: Form): number {
  let n = Number(was.bar !== is.bar) + Number(was.days !== is.days) + Number(was.lang !== is.lang)
  for (const code of new Set([...Object.keys(was.texts), ...Object.keys(is.texts)])) {
    const a = was.texts[code] ?? NONE
    const b = is.texts[code] ?? NONE
    n += Number(a.title !== b.title) + Number(a.body !== b.body)
  }
  return n
}

export function DraftEditor({ loaded }: { loaded: AdminAnnouncement }) {
  const [base, setBase] = useState(loaded)
  const [form, setForm] = useState(() => formOf(loaded))
  const codes = useMemo(
    () => [...new Set([...languages.map((l) => l.code as string), ...Object.keys(form.texts)])],
    [form.texts],
  )
  const [at, setAt] = useState(() =>
    loaded.texts[loaded.lang] || languages.some((l) => l.code === loaded.lang) ? loaded.lang : languages[0].code,
  )
  const [saving, setSaving] = useState(false)
  // Somebody else saved: said above the text. `adopted` when what is shown is already their version.
  const [elsewhere, setElsewhere] = useState<'' | 'kept' | 'adopted'>('')
  const [sending, setSending] = useState<AdminAnnouncement | null>(null)
  const [removing, setRemoving] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const wide = useWide()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { path } = useAdminPaths()
  const titleId = useId()
  const bodyId = useId()
  const daysId = useId()
  const body = useRef<HTMLTextAreaElement>(null)

  const changed = changes(formOf(base), form)
  const text = form.texts[at] ?? NONE
  const missing = (code: string) => !form.texts[code]?.title || !form.texts[code]?.body
  const write = (patch: Partial<AnnouncementText>) =>
    setForm((f) => ({ ...f, texts: { ...f.texts, [at]: { ...(f.texts[at] ?? NONE), ...patch } } }))
  const input: AnnouncementInput = {
    kind: base.kind,
    audience: 'all',
    bar: base.kind === 'critical' || (base.kind === 'important' && form.bar),
    barDays: daysOk(form.days) ? daysOf(form.days) : base.barDays,
    mail: false,
    lang: form.lang,
    texts: Object.fromEntries(Object.entries(form.texts).filter(([, t]) => t.title || t.body)),
  }
  const daysWrong = base.kind !== 'general' && !daysOk(form.days)

  const adopt = (a: AdminAnnouncement) => {
    qc.setQueryData(announcementKeys.one(a.id), a)
    void qc.invalidateQueries({ queryKey: announcementKeys.all, refetchType: 'none' })
    setBase(a)
    setForm(formOf(a))
  }
  const reload = async () => {
    try {
      adopt(await announcementsApi.get(base.id))
      setElsewhere('adopted')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tan.editor.loadFailed)
    }
  }
  // The draft as the server has it now, or null when it could not be saved.
  const save = async (): Promise<AdminAnnouncement | null> => {
    if (daysWrong) {
      toast.error(tan.editor.daysRange)
      return null
    }
    setSaving(true)
    try {
      const saved = await announcementsApi.put(base.id, { ...input, rev: base.rev })
      adopt(saved)
      setElsewhere('')
      return saved
    } catch (e) {
      if (e instanceof ApiError && e.code === 'conflict') setElsewhere('kept')
      else toast.error(e instanceof Error ? e.message : tan.editor.saveFailed)
      return null
    } finally {
      setSaving(false)
    }
  }
  const send = async () => {
    setElsewhere('')
    const draft = changed > 0 ? await save() : base
    if (draft) setSending(draft)
  }

  // Puts `before` and `after` around what is selected (or a stand-in), through the field's own undo where there is one.
  const insert = (make: (selected: string) => { text: string; from: number; to: number }, lines = false) => {
    const el = body.current
    if (!el) return
    let { selectionStart: a, selectionEnd: b } = el
    if (lines) {
      a = el.value.lastIndexOf('\n', a - 1) + 1
      const end = el.value.indexOf('\n', b)
      b = end < 0 ? el.value.length : end
    }
    const next = make(el.value.slice(a, b))
    el.focus()
    el.setSelectionRange(a, b)
    if (!document.execCommand?.('insertText', false, next.text))
      write({ body: el.value.slice(0, a) + next.text + el.value.slice(b) })
    requestAnimationFrame(() => el.setSelectionRange(a + next.from, a + next.to))
  }
  const around = (mark: string) =>
    insert((s) => {
      const inner = s || tan.editor.linkText
      return { text: `${mark}${inner}${mark}`, from: mark.length, to: mark.length + inner.length }
    })
  const format = (tool: (typeof TOOLS)[number]['id']) => {
    if (tool === 'bold') around('**')
    else if (tool === 'italic') around('*')
    else if (tool === 'link')
      insert((s) => {
        const inner = s || tan.editor.linkText
        return { text: `[${inner}](https://)`, from: inner.length + 3, to: inner.length + 11 }
      })
    else
      insert((s) => {
        const text = s
          .split('\n')
          .map((l) => `- ${l}`)
          .join('\n')
        return { text, from: text.length, to: text.length }
      }, true)
  }

  const count = (value: string, max: number) => {
    const n = [...value].length
    return (
      <span className={`text-xs tabular-nums ${n > max ? 'text-danger-text' : 'text-muted-foreground'}`}>
        {tan.editor.count(n, max)}
      </span>
    )
  }
  const preview = <Preview input={input} lang={at} />
  const title = base.texts[base.lang]?.title || tan.list.untitled

  return (
    <AdminPage
      contentKey={base.id}
      title={title}
      description={`${tan.states.draft} · ${tan.kinds[base.kind]}`}
      actions={
        <>
          {!wide && (
            <Button
              type="button"
              variant="outline"
              data-slot="announcement-preview-open"
              aria-label={tan.editor.preview}
              className="max-[479px]:w-9 max-[479px]:px-0"
              onClick={() => setPreviewing(true)}
            >
              <Eye aria-hidden="true" />
              <span className="max-[479px]:sr-only">{tan.editor.preview}</span>
            </Button>
          )}
          <Button type="button" data-slot="announcement-send-open" busy={saving} onClick={() => void send()}>
            <Send aria-hidden="true" />
            {tan.editor.send}
          </Button>
          <RowActionsMenu
            label={tan.editor.more}
            actions={[
              {
                label: tan.editor.remove,
                icon: <Trash2 aria-hidden="true" />,
                danger: true,
                onSelect: () => setRemoving(true),
              },
            ]}
          />
        </>
      }
    >
      <Reveal open={elsewhere !== ''}>
        {elsewhere !== '' && (
          <div
            role="alert"
            data-slot="announcement-conflict"
            className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-warning/50 bg-warning/5 p-3 text-sm"
          >
            <p className="min-w-0 flex-1 basis-48">
              {elsewhere === 'kept' ? tan.editor.conflict : tan.editor.changedElsewhere}
            </p>
            {elsewhere === 'kept' && (
              <Button type="button" variant="outline" size="sm" onClick={() => void reload()}>
                {tan.editor.reload}
              </Button>
            )}
          </div>
        )}
      </Reveal>
      <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(18rem,2fr)]">
        <div className="grid max-w-2xl min-w-0 content-start gap-6">
          <section className="grid min-w-0 gap-3" aria-label={tan.editor.text}>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <LanguageSelect
                value={at}
                onChange={setAt}
                codes={codes}
                standard={form.lang}
                missing={missing}
                onDefault={() => setForm((f) => ({ ...f, lang: at }))}
              />
              <p className="min-w-0 flex-1 basis-40 text-xs text-muted-foreground">
                {tan.editor.defaultHelp(languageName(form.lang))}
              </p>
            </div>
            <div className="grid gap-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <Label htmlFor={titleId}>{tan.editor.title}</Label>
                {count(text.title, TITLE_MAX)}
              </div>
              <Input
                id={titleId}
                lang={at}
                value={text.title}
                autoComplete="off"
                onChange={(e) => write({ title: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <Label htmlFor={bodyId}>{tan.editor.body}</Label>
                {count(text.body, BODY_MAX)}
              </div>
              <div role="toolbar" aria-label={tan.editor.toolbar} className="flex gap-1">
                {TOOLS.map(({ id, Icon }) => (
                  <Button
                    key={id}
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="touch-hit"
                    aria-label={tan.editor[id]}
                    title={tan.editor[id]}
                    // The selection stays where it is.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => format(id)}
                  >
                    <Icon aria-hidden="true" />
                  </Button>
                ))}
              </div>
              <Textarea
                ref={body}
                id={bodyId}
                lang={at}
                rows={12}
                value={text.body}
                onChange={(e) => write({ body: e.target.value })}
                className="max-h-[60dvh] min-h-48 break-words"
              />
              <p className="text-xs text-muted-foreground">{tan.editor.bodyHelp}</p>
            </div>
          </section>
          {base.kind !== 'general' && (
            <section className="grid min-w-0 gap-3 border-t pt-4" data-slot="announcement-channels">
              <h2 className="text-sm font-medium">{tan.editor.channels}</h2>
              <div className="flex min-w-0 items-start justify-between gap-4">
                <div className="grid min-w-0 gap-0.5">
                  <p className="text-sm">{tan.editor.bar}</p>
                  <p className="text-xs text-muted-foreground">
                    {base.kind === 'critical' ? tan.editor.barCritical : tan.editor.barImportant}
                  </p>
                </div>
                {base.kind === 'important' && (
                  <Switch
                    aria-label={tan.editor.bar}
                    checked={form.bar}
                    onCheckedChange={(bar) => setForm((f) => ({ ...f, bar }))}
                  />
                )}
              </div>
              <Reveal open={input.bar}>
                {input.bar && (
                  <div className="grid gap-1.5">
                    <Label htmlFor={daysId}>{tan.editor.days}</Label>
                    <div className="flex items-center gap-2">
                      <Input
                        id={daysId}
                        inputMode="numeric"
                        autoComplete="off"
                        value={form.days}
                        aria-invalid={daysWrong || undefined}
                        onChange={(e) => setForm((f) => ({ ...f, days: e.target.value }))}
                        className="w-24"
                      />
                      <span className="text-sm text-muted-foreground">{tan.editor.daysSuffix}</span>
                    </div>
                    {daysWrong && <p className="text-xs text-danger-text">{tan.editor.daysRange}</p>}
                  </div>
                )}
              </Reveal>
            </section>
          )}
        </div>
        {wide && (
          <aside
            className="min-w-0 self-start xl:sticky xl:top-[calc(var(--topbar-h)+1rem)]"
            aria-label={tan.preview.title}
          >
            {preview}
          </aside>
        )}
      </div>
      <SaveBar
        count={changed}
        saving={saving}
        onSave={() => void save().then((a) => a && toast.success(tan.editor.saved))}
        onDiscard={() => setForm(formOf(base))}
      />
      <LeaveGuard count={changed} />
      {!wide && (
        <ResponsiveDialog
          open={previewing}
          onOpenChange={setPreviewing}
          title={tan.preview.title}
          footer={
            <Button type="button" variant="outline" onClick={() => setPreviewing(false)}>
              {tan.dialog.close}
            </Button>
          }
        >
          <div className="py-1">{preview}</div>
        </ResponsiveDialog>
      )}
      {sending && (
        <SendDialog
          draft={sending}
          onClose={() => setSending(null)}
          onSent={(sent) => {
            setSending(null)
            qc.setQueryData(announcementKeys.one(sent.id), sent)
            void qc.invalidateQueries({ queryKey: announcementKeys.all })
            void qc.invalidateQueries({ queryKey: ['notifications'] })
            toast.success(tan.send.sent)
          }}
          onChanged={() => {
            setSending(null)
            void reload()
          }}
        />
      )}
      {removing && (
        <ConfirmAction
          title={tan.editor.removeTitle}
          text={tan.editor.removeText}
          confirm={tan.editor.removeConfirm}
          onClose={() => setRemoving(false)}
          run={async () => {
            await announcementsApi.remove(base.id)
            setForm(formOf(base))
            // The list reads again when it comes; the deleted draft is not asked for.
            void qc.invalidateQueries({ queryKey: announcementKeys.all, refetchType: 'none' })
            toast.success(tan.editor.removed)
            // After the form is as saved, so that leaving is not asked about.
            setTimeout(() => void navigate(path('announcements')))
          }}
        />
      )}
    </AdminPage>
  )
}
