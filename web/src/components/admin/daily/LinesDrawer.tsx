import { useMemo, useState } from 'react'
import { Eye, Pencil, Save, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { adminApi, useDeleteDailyLines, useSaveDailyLines } from '@/api/admin'
import type { AdminDaily, DailyLine, LinesFormat } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import { useQuestion } from '@/components/ui/question'
import { Input } from '@/components/ui/input'
import { NativeSelect } from '@/components/ui/native-select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { LangTabs } from './LangTabs'
import { d, message } from './words'
import { CARD_EDGE } from '@/lib/density'
import { ScrollDown } from '@/components/ui/scroll-down'

// The tabs of the lines: "all languages", the server's languages, then any language that already has lines.
export const lineTabs = (data: Pick<AdminDaily, 'languages' | 'lines'>) => [
  '',
  ...data.languages,
  ...Object.keys(data.lines.byLang).filter((l) => l !== '' && !data.languages.includes(l)),
]

// The administrators' own lines, in a drawer: pasted or uploaded text (a format, a preview of the split that can be
// corrected row by row, or the saved lines to edit) kept for one language at a time, and the deletion of a language's
// lines after a second confirmation. Saving replaces what that language had.
export function LinesDrawer({
  data,
  lang,
  onClose,
}: {
  data: Pick<AdminDaily, 'languages' | 'lines'>
  // The language the drawer opens on.
  lang: string
  onClose: () => void
}) {
  const save = useSaveDailyLines()
  const del = useDeleteDailyLines()
  const tabs = useMemo(() => lineTabs(data), [data])
  const [tab, setTab] = useState(lang)
  const [text, setText] = useState('')
  const [format, setFormat] = useState<LinesFormat>('lines')
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  // The lines as split, shown to be corrected before they are kept (null: the text is sent as it is).
  const [rows, setRows] = useState<DailyLine[] | null>(null)
  const [busy, setBusy] = useState<'preview' | 'saved' | null>(null)
  const count = data.lines.byLang[tab] ?? 0
  const send = () => {
    setError('')
    save.mutate(rows ? { lang: tab, lines: rows.filter((r) => r.text.trim() !== '') } : { lang: tab, text, format }, {
      onSuccess: () => {
        setText('')
        setRows(null)
        toast.success(d.linesSaved)
      },
      onError: (e) => setError(message(e)),
    })
  }
  const load = async (what: 'preview' | 'saved') => {
    setError('')
    setBusy(what)
    try {
      const got =
        what === 'preview' ? await adminApi.previewDailyLines({ text, format }) : await adminApi.dailyLines(tab)
      setRows(got.lines)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(null)
    }
  }
  const setRow = (i: number, patch: Partial<DailyLine>) =>
    setRows((all) => (all ? all.map((r, at) => (at === i ? { ...r, ...patch } : r)) : all))
  // Typed, pasted or uploaded text, or split rows being corrected, are lost on closing: ask first.
  const entered = text.trim() !== '' || rows !== null
  const { ask, question } = useQuestion(entered)
  const close = async () => {
    if (entered && !(await ask(d.discardInput))) return
    onClose()
  }
  return (
    <Sheet open asks onOpenChange={(o) => !o && void close()}>
      {question}
      <SheetContent
        side="right"
        data-slot="lines-drawer"
        className="w-full gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl"
      >
        <SheetHeader className="gap-1 p-4 pr-14">
          <SheetTitle className="text-base leading-snug">{d.linesTitle}</SheetTitle>
          <SheetDescription>{d.linesTotal(data.lines.total, data.lines.max)}</SheetDescription>
        </SheetHeader>
        <ScrollDown
          className="scroll-gutter grid min-h-0 min-w-0 flex-1 grid-cols-1 content-start gap-3 overscroll-contain p-4"
          data-slot="lines-body"
        >
          <p className="text-xs break-words text-muted-foreground">{d.linesHelp}</p>
          <LangTabs
            langs={tabs}
            value={tab}
            onChange={(l) => {
              setTab(l)
              setConfirming(false)
            }}
            label={d.linesTitle}
          />
          <p className="text-sm">{d.linesOfLang(count)}</p>
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label={d.linesText}
            placeholder={d.linesPlaceholder}
            className="min-h-28"
          />
          <div className="flex flex-wrap items-center gap-2">
            <NativeSelect
              value={format}
              onChange={(e) => setFormat(e.target.value as LinesFormat)}
              aria-label={d.linesFormat}
              className="w-64 max-w-full"
            >
              <option value="lines">{d.formatLines}</option>
              <option value="markdown">{d.formatMarkdown}</option>
              <option value="csv">{d.formatCsv}</option>
            </NativeSelect>
            <label className="inline-flex h-10 cursor-pointer items-center rounded-lg border px-3 text-sm hover:bg-muted sm:h-8">
              {d.linesUpload}
              <input
                type="file"
                accept=".txt,.md,.csv,text/plain,text/markdown,text/csv"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (!f) return
                  if (/\.md$/i.test(f.name)) setFormat('markdown')
                  if (/\.csv$/i.test(f.name)) setFormat('csv')
                  void f.text().then(setText)
                  e.target.value = ''
                }}
              />
            </label>
            <Button
              variant="outline"
              onClick={() => void load('preview')}
              busy={busy === 'preview' && d.linesPreview}
              disabled={busy !== null || text.trim() === ''}
            >
              <Eye aria-hidden="true" />
              {d.linesPreview}
            </Button>
            <Button
              variant="outline"
              onClick={() => void load('saved')}
              busy={busy === 'saved' && d.linesEditSaved}
              disabled={busy !== null || count === 0}
            >
              <Pencil aria-hidden="true" />
              {d.linesEditSaved}
            </Button>
          </div>
          {rows && (
            <div className={`grid min-w-0 gap-2 rounded-lg border p-3 ${CARD_EDGE}`} data-slot="lines-preview">
              <p className="text-xs break-words text-muted-foreground">{d.linesPreviewHelp(rows.length)}</p>
              <ol className="grid gap-2">
                {rows.slice(0, 200).map((r, i) => (
                  <li
                    key={i}
                    className={`grid min-w-0 gap-1.5 rounded-md border p-2 ${CARD_EDGE}`}
                    data-slot="lines-row"
                  >
                    <Textarea
                      value={r.text}
                      onChange={(e) => setRow(i, { text: e.target.value })}
                      aria-label={d.linesRowText(i + 1)}
                      className="min-h-12"
                    />
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <Input
                        value={r.author ?? ''}
                        onChange={(e) => setRow(i, { author: e.target.value })}
                        aria-label={d.linesRowAuthor(i + 1)}
                        placeholder={d.lineAuthor}
                        className="w-full min-w-0 sm:w-40"
                        data-field="author"
                      />
                      <Input
                        value={r.source ?? ''}
                        onChange={(e) => setRow(i, { source: e.target.value })}
                        aria-label={d.linesRowSource(i + 1)}
                        placeholder={d.lineSource}
                        className="w-full min-w-0 sm:w-48"
                        data-field="source"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={d.linesRowRemove(i + 1)}
                        onClick={() => setRows((all) => (all ? all.filter((_, at) => at !== i) : all))}
                      >
                        <X />
                      </Button>
                    </div>
                  </li>
                ))}
              </ol>
              {rows.length > 200 && (
                <p className="text-xs text-muted-foreground">{d.linesPreviewMore(rows.length - 200)}</p>
              )}
              <div>
                <Button variant="ghost" size="sm" onClick={() => setRows(null)}>
                  {d.linesPreviewClose}
                </Button>
              </div>
            </div>
          )}
        </ScrollDown>
        <div className="grid min-w-0 gap-2 border-t p-4" data-slot="lines-footer">
          <FormNotice>{error}</FormNotice>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={send}
              busy={save.isPending && d.linesSave}
              disabled={rows ? rows.length === 0 : text.trim() === ''}
            >
              <Save aria-hidden="true" />
              {d.linesSave}
            </Button>
            <Button type="button" variant="outline" onClick={close}>
              {d.cancel}
            </Button>
            {confirming ? (
              <Button
                type="button"
                variant="destructive"
                className="ml-auto"
                busy={del.isPending && d.deleteConfirm}
                onClick={() =>
                  del.mutate(tab, {
                    onSuccess: () => {
                      setConfirming(false)
                      toast.success(d.linesDeleted)
                    },
                    onError: (e) => setError(message(e)),
                  })
                }
              >
                {d.deleteConfirm}
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                className="ml-auto text-destructive"
                disabled={del.isPending || count === 0}
                onClick={() => setConfirming(true)}
              >
                <Trash2 />
                {d.linesDelete}
              </Button>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
