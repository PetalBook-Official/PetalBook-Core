import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import { Pencil, Play, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useDeleteDailyApi, useSaveDailyApi, useTryDailyApi } from '@/api/admin'
import { dayOf } from '@/api/hooks'
import type { DailyApi, DailyScopeData, DailyTryResult, KnownLanguage } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { Spinner } from '@/components/common'
import { Button } from '@/components/ui/button'
import { useQuestion } from '@/components/ui/question'
import { Input } from '@/components/ui/input'
import { OptionalMark, RequiredMark } from '@/components/ui/field-mark'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { Reveal } from '@/components/ui/motion'
import { canonicalTag } from '@/lib/langTags'
import { LanguagePicker } from './LanguagePicker'
import { TryResult } from './TryResult'
import { d, message } from './words'
import { CARD_EDGE } from '@/lib/density'

export type HeaderRow = { name: string; set: boolean; value: string; changing: boolean }
export type MapRow = { tag: string; code: string }
export type Form = Omit<DailyApi, 'headers' | 'note' | 'langMap' | 'builtin' | 'languages'> & {
  headers: HeaderRow[]
  langMap: MapRow[]
}

export const blankForm = (): Form => ({
  id: '',
  name: '',
  lang: '',
  url: 'https://',
  headers: [],
  langMap: [],
  text: '',
  source: '',
  author: '',
  link: '',
  refresh: 'daily',
  refreshMinutes: 60,
  skipNew: true,
  rps: 1,
  enabled: true,
})
export const formOf = (a: DailyApi): Form => ({
  id: a.id,
  name: a.name,
  lang: a.lang,
  url: a.url,
  text: a.text,
  source: a.source,
  author: a.author,
  link: a.link,
  refresh: a.refresh,
  refreshMinutes: a.refreshMinutes,
  skipNew: a.skipNew,
  rps: a.rps,
  enabled: a.enabled,
  headers: (a.headers ?? []).map((h) => ({ name: h.name, set: h.set === true, value: '', changing: false })),
  langMap: Object.entries(a.langMap ?? {}).map(([tag, code]) => ({ tag, code })),
})
// What is sent: a header whose value was not typed has only its name, which keeps the saved value.
// When the address is not the saved one the server keeps no header value, so every header is typed again.
// A row of the language mapping with a tag and a code is a mapping; the others are left out.
export const payloadOf = (f: Form, saved: string): Omit<DailyApi, 'note'> => ({
  ...f,
  refreshMinutes: f.refresh === 'minutes' ? f.refreshMinutes : 0,
  headers: f.headers
    .filter((h) => h.name.trim() !== '')
    .map((h) =>
      h.set && f.url === saved && (!h.changing || h.value === '')
        ? { name: h.name.trim() }
        : { name: h.name.trim(), value: h.value },
    ),
  langMap: Object.fromEntries(
    f.langMap
      .filter((r) => r.tag.trim() !== '' && r.code.trim() !== '')
      .map((r) => [canonicalTag(r.tag) ?? r.tag.trim(), r.code.trim()]),
  ),
})

// An external interface being made or edited, in a drawer: its fields, a try of the form as it stands, and (for a saved
// one) its deletion after a second confirmation. The built-in interfaces are never edited, only switched.
export function ApiDrawer({
  api,
  data,
  tenant,
  onClose,
}: {
  // The interface to edit; null makes a new one.
  api: DailyApi | null
  data: DailyScopeData
  tenant?: string
  onClose: () => void
}) {
  // Whether the form differs from what it opened with, kept by the editor; closing it then asks first.
  const dirtyRef = useRef(false)
  const { ask, question } = useQuestion()
  const close = async () => {
    if (dirtyRef.current && !(await ask(d.discardInput))) return
    onClose()
  }
  return (
    <Sheet open asks onOpenChange={(o) => !o && void close()}>
      {question}
      <SheetContent
        side="right"
        data-slot="api-drawer"
        className="w-full gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl"
      >
        <SheetHeader className="gap-1 border-b p-4 pr-14">
          <SheetTitle className="text-base leading-snug break-words">{api ? api.name : d.addApi}</SheetTitle>
          <SheetDescription>{api ? api.id : d.list.apiDrawerNew}</SheetDescription>
        </SheetHeader>
        <ApiEditor
          key={api?.id ?? 'new'}
          initial={api ? formOf(api) : blankForm()}
          tenant={tenant}
          existing={api !== null}
          languages={data.languages}
          known={data.knownLanguages}
          dirtyRef={dirtyRef}
          onClose={onClose}
          onCancel={() => void close()}
        />
      </SheetContent>
    </Sheet>
  )
}

function ApiEditor({
  initial,
  tenant,
  existing,
  languages,
  known,
  dirtyRef,
  onClose,
  onCancel,
}: {
  initial: Form
  tenant?: string
  existing: boolean
  languages: string[]
  known: readonly KnownLanguage[]
  dirtyRef: MutableRefObject<boolean>
  // Closing after a save or a deletion, and the Cancel button, which asks first when there is input.
  onClose: () => void
  onCancel: () => void
}) {
  const [f, setF] = useState<Form>(initial)
  useEffect(() => {
    dirtyRef.current = JSON.stringify(f) !== JSON.stringify(initial)
  }, [dirtyRef, f, initial])
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [result, setResult] = useState<DailyTryResult | null>(null)
  const [tryLang, setTryLang] = useState(initial.lang || languages[0] || 'en-US')
  const save = useSaveDailyApi(tenant)
  const del = useDeleteDailyApi(tenant)
  const tryIt = useTryDailyApi(tenant)
  // The saved values go with the saved address: with another one they are typed again.
  const urlChanged = f.url !== initial.url
  const set = (patch: Partial<Form>) => setF((x) => ({ ...x, ...patch }))
  const setHeader = (i: number, patch: Partial<HeaderRow>) =>
    setF((x) => ({ ...x, headers: x.headers.map((h, j) => (j === i ? { ...h, ...patch } : h)) }))
  const langs = ['', ...languages, ...(f.lang !== '' && !languages.includes(f.lang) ? [f.lang] : [])]
  const setMapRow = (i: number, patch: Partial<MapRow>) =>
    setF((x) => ({ ...x, langMap: x.langMap.map((r, j) => (j === i ? { ...r, ...patch } : r)) }))
  // `required` marks the label with a star and the input aria-required; the others say (optional).
  const field = (
    key: 'id' | 'name' | 'url' | 'text' | 'source' | 'author' | 'link',
    label: string,
    required: boolean,
    help?: string,
    extra?: Partial<React.ComponentProps<'input'>>,
  ) => (
    <div className="grid min-w-0 grid-cols-1 content-start gap-1.5">
      <Label htmlFor={`api-${key}`}>
        {label}
        {required ? <RequiredMark /> : <OptionalMark />}
      </Label>
      <Input
        id={`api-${key}`}
        value={f[key]}
        onChange={(e) => set({ [key]: e.target.value })}
        autoComplete="off"
        aria-required={required ? 'true' : undefined}
        className="w-full min-w-0"
        {...extra}
      />
      {help && <p className="text-xs break-words text-muted-foreground">{help}</p>}
    </div>
  )

  return (
    <form
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      data-slot="api-form"
      onSubmit={(e) => {
        e.preventDefault()
        setError('')
        const missing = urlChanged ? f.headers.find((h) => h.set && h.name.trim() !== '' && h.value === '') : undefined
        if (missing) return setError(d.headerNeedsValue(missing.name))
        save.mutate(payloadOf(f, initial.url), {
          onSuccess: () => {
            toast.success(d.saved)
            onClose()
          },
          onError: (err) => setError(message(err)),
        })
      }}
    >
      <div
        className="scroll-gutter grid min-w-0 flex-1 grid-cols-1 content-start gap-4 overflow-y-auto overscroll-contain p-4"
        data-slot="api-form-body"
      >
        <div className="grid items-start grid-cols-1 gap-3 @xl:grid-cols-2">
          {field('id', d.fieldId, true, d.fieldIdHelp, { readOnly: existing })}
          {field('name', d.fieldName, true)}
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-1.5" data-slot="api-lang">
          <Label htmlFor="api-lang">
            {d.fieldLang} <OptionalMark />
          </Label>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border px-2.5 py-0.5 text-sm break-all" data-slot="api-lang-value">
              {f.lang === '' ? d.allLanguages : f.lang}
            </span>
            {f.lang !== '' && (
              <Button type="button" variant="ghost" size="xs" onClick={() => set({ lang: '' })}>
                {d.allLanguages}
              </Button>
            )}
          </div>
          <LanguagePicker id="api-lang" known={known} onPick={(tag) => set({ lang: tag })} />
          <p className="text-xs break-words text-muted-foreground">{d.fieldLangHelp}</p>
        </div>
        {field('url', d.fieldUrl, true, d.fieldUrlHelp)}
        <fieldset className="grid min-w-0 grid-cols-1 gap-2" data-slot="api-langmap">
          <legend className="text-sm font-medium">
            {d.fieldLangMap} <OptionalMark />
          </legend>
          <p className="text-xs break-words text-muted-foreground">{d.fieldLangMapHelp}</p>
          {f.langMap.map((r, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2" data-slot="api-langmap-row">
              <Input
                aria-label={d.langMapTag}
                placeholder="zh-CN"
                value={r.tag}
                onChange={(e) => setMapRow(i, { tag: e.target.value })}
                className="w-full min-w-0 @xl:w-40"
                autoComplete="off"
              />
              <span aria-hidden="true">→</span>
              <Input
                aria-label={d.langMapCode}
                placeholder="zh"
                value={r.code}
                onChange={(e) => setMapRow(i, { code: e.target.value })}
                className="w-full min-w-0 @xl:w-40"
                autoComplete="off"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={d.langMapRemove}
                title={d.langMapRemove}
                onClick={() => setF((x) => ({ ...x, langMap: x.langMap.filter((_, j) => j !== i) }))}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setF((x) => ({ ...x, langMap: [...x.langMap, { tag: '', code: '' }] }))}
            >
              <Plus />
              {d.langMapAdd}
            </Button>
          </div>
        </fieldset>

        <fieldset className="grid min-w-0 grid-cols-1 gap-2">
          <legend className="text-sm font-medium">
            {d.headers} <OptionalMark />
          </legend>
          <p className="text-xs break-words text-muted-foreground">{d.headersHelp}</p>
          <Reveal open={!!(urlChanged && f.headers.some((h) => h.set))}>
            {urlChanged && f.headers.some((h) => h.set) && (
              <p className="text-xs break-words text-muted-foreground" data-slot="header-again">
                {d.headerAgain}
              </p>
            )}
          </Reveal>
          {f.headers.map((h, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2" data-slot="api-header">
              <Input
                aria-label={d.headerName}
                placeholder="X-Api-Key"
                value={h.name}
                readOnly={h.set}
                onChange={(e) => setHeader(i, { name: e.target.value })}
                className="w-full min-w-0 @xl:w-44"
                autoComplete="off"
              />
              {h.set && !h.changing && !urlChanged ? (
                <>
                  <span className="text-sm text-muted-foreground">{d.headerSet}</span>
                  <Button type="button" variant="outline" size="xs" onClick={() => setHeader(i, { changing: true })}>
                    <Pencil aria-hidden="true" />
                    {d.headerChange}
                  </Button>
                </>
              ) : (
                <Input
                  aria-label={d.headerValue}
                  type="password"
                  placeholder={h.set && !urlChanged ? d.headerKeep : d.headerValue}
                  value={h.value}
                  onChange={(e) => setHeader(i, { value: e.target.value })}
                  className="w-full min-w-0 @xl:w-60"
                  autoComplete="off"
                />
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={d.headerRemove}
                title={d.headerRemove}
                onClick={() => setF((x) => ({ ...x, headers: x.headers.filter((_, j) => j !== i) }))}
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                setF((x) => ({ ...x, headers: [...x.headers, { name: '', set: false, value: '', changing: false }] }))
              }
            >
              <Plus />
              {d.headerAdd}
            </Button>
          </div>
        </fieldset>

        <div className="grid items-start grid-cols-1 gap-3 @xl:grid-cols-3">
          {field('text', d.fieldText, true, d.fieldTextHelp)}
          {field('source', d.fieldSource, false)}
          {field('author', d.fieldAuthor, false)}
        </div>
        {field('link', d.fieldLink, false, `${d.fieldLinkHelp} ${d.fieldLinkNoHeaders}`)}

        <div className="grid items-start grid-cols-1 gap-3 @xl:grid-cols-3">
          <div className="grid min-w-0 content-start gap-1.5">
            <Label htmlFor="api-refresh">{d.fieldRefresh}</Label>
            <NativeSelect
              id="api-refresh"
              value={f.refresh}
              onChange={(e) => set({ refresh: e.target.value as Form['refresh'] })}
            >
              <option value="daily">{d.refreshDaily}</option>
              <option value="hourly">{d.refreshHourly}</option>
              <option value="minutes">{d.refreshMinutes}</option>
            </NativeSelect>
          </div>
          {f.refresh === 'minutes' && (
            <div className="pb-fade grid content-start gap-1.5">
              <Label htmlFor="api-minutes">{d.fieldMinutes}</Label>
              <Input
                id="api-minutes"
                type="number"
                min={1}
                max={1440}
                value={f.refreshMinutes}
                onChange={(e) => set({ refreshMinutes: Number(e.target.value) })}
              />
            </div>
          )}
          <div className="grid content-start gap-1.5">
            <Label htmlFor="api-rps">{d.fieldRps}</Label>
            <Input
              id="api-rps"
              type="number"
              min={0.01}
              max={100}
              step="any"
              value={f.rps}
              onChange={(e) => set({ rps: Number(e.target.value) })}
            />
            <p className="text-xs break-words text-muted-foreground">{d.fieldRpsHelp}</p>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={f.skipNew} onCheckedChange={(on) => set({ skipNew: on })} aria-label={d.fieldSkipNew} />
          <span>
            {d.fieldSkipNew}
            <span className="block text-xs break-words text-muted-foreground">{d.fieldSkipNewHelp}</span>
          </span>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={f.enabled} onCheckedChange={(on) => set({ enabled: on })} aria-label={d.fieldEnabled} />
          {d.fieldEnabled}
        </label>

        <div
          className={`grid min-w-0 grid-cols-1 gap-2 rounded-lg border bg-muted/30 p-3 ${CARD_EDGE}`}
          data-slot="api-try"
        >
          <div className="flex flex-wrap items-center gap-2">
            <NativeSelect
              aria-label={d.tryLang}
              value={tryLang}
              onChange={(e) => setTryLang(e.target.value)}
              className="w-32"
            >
              {langs
                .filter((l) => l !== '')
                .map((l) => (
                  <option key={l} value={l}>
                    {l}
                  </option>
                ))}
            </NativeSelect>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={tryIt.isPending}
              onClick={() =>
                tryIt.mutate(
                  { api: payloadOf(f, initial.url), lang: tryLang, date: dayOf(new Date()).date },
                  { onSuccess: setResult, onError: (e) => setResult({ ok: false, message: message(e) }) },
                )
              }
            >
              {tryIt.isPending ? <Spinner /> : <Play aria-hidden="true" />}
              {tryIt.isPending ? d.trying : d.tryButton}
            </Button>
          </div>
          {result && <TryResult result={result} />}
        </div>
      </div>
      <div className="grid min-w-0 gap-2 border-t p-4" data-slot="api-form-footer">
        <FormNotice>{error}</FormNotice>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Spinner />}
            {d.save}
          </Button>
          <Button type="button" variant="outline" onClick={onCancel}>
            {d.cancel}
          </Button>
          {existing &&
            (confirming ? (
              <Button
                type="button"
                variant="destructive"
                disabled={del.isPending}
                onClick={() =>
                  del.mutate(f.id, {
                    onSuccess: () => {
                      toast.success(d.deleted)
                      onClose()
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
                onClick={() => setConfirming(true)}
              >
                <Trash2 />
                {d.deleteAsk}
              </Button>
            ))}
        </div>
      </div>
    </form>
  )
}
