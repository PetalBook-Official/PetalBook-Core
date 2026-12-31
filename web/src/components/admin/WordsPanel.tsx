// The words of the word filter (docs/api.md, "The filter"), in the console that has them: the site's, or an
// organization's. What the filter does now, with the way to change it; the lists, one at a time; and one button that
// adds words. A list holds 1,000: a few are shown, the rest on request, with a search.

import { useState } from 'react'
import { Link } from 'react-router'
import { useSiteSettings, useTenantSettings } from '@/api/admin'
import { useSession, errorMessage } from '@/api/hooks'
import type { ModerationWords, ModerationWordsChanged, WordList } from '@/api/types'
import { ErrorState } from '@/components/common'
import { AddButton, FormDialog } from '@/components/people/FormDialog'
import { RowMenu } from '@/components/people/RowMenu'
import { LongList, useListView } from '@/components/sharing/People'
import { SectionSkeleton } from '@/components/skeletons'
import { Label } from '@/components/ui/label'
import { Arrive, Reveal, Swap } from '@/components/ui/motion'
import { NativeSelect } from '@/components/ui/native-select'
import { Segmented } from '@/components/ui/segmented'
import { Textarea } from '@/components/ui/textarea'
import { useWords, useWordsChange } from '@/api/words'
import { useOwnToast } from '@/lib/ownToast'
import { can, ownTenantOf } from '@/lib/access'
import { CARD_EDGE } from '@/lib/density'
import { failureText } from '@/lib/failure'
import { t } from '@/i18n'
import { tfl } from '@/i18n/filter'
import { useAcrossSite, useAdminPaths, useScope } from './TenantScope'
import { groupOfKey } from './settings/categories'

const words = tfl.words
const KEY = 'moderation.filter'
// How many may be added or removed in one request.
const AT_ONCE = 1000

export function WordsPanel() {
  const isSite = useAcrossSite()
  const scope = useScope()
  const me = useSession().data?.user
  const tenant = isSite ? undefined : (scope ?? ownTenantOf(me)?.id)
  if (!isSite && !tenant) return null
  return <Words key={tenant ?? ''} tenant={tenant} />
}

// The lines typed, each a word or a phrase.
export const linesOf = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim().replace(/\s+/g, ' '))
    .filter(Boolean)

function Words({ tenant }: { tenant: string | undefined }) {
  const q = useWords(tenant)
  const me = useSession().data?.user
  const may = can(me, 'tenant.settings.write')
  const change = useWordsChange(tenant)
  const own = useOwnToast()
  const [list, setList] = useState<WordList>('refuse')
  const [adding, setAdding] = useState(false)

  const lists: WordList[] = tenant ? ['refuse', 'flag'] : ['refuse', 'flag', 'allow']
  const failed = (e: unknown) => own.error(t.fmt.labeled(words.changeFailed, failureText(e)))
  const move = (word: string, to: WordList) =>
    void change
      .mutateAsync({ list: to, add: [word] })
      .then(() => own.success(words.moved(word, words.list[to])), failed)
  const remove = (word: string, from: WordList) =>
    void change.mutateAsync({ list: from, remove: [word] }).then(
      () =>
        own.success(words.removed(word), {
          action: {
            label: words.undo,
            onClick: () => void change.mutateAsync({ list: from, add: [word] }).catch(failed),
          },
        }),
      failed,
    )

  const data = q.data
  return (
    <div className="grid w-full max-w-3xl min-w-0 gap-4" data-slot="words-panel">
      <Now tenant={tenant} data={data} />
      <Arrive waiting={q.isPending && <SectionSkeleton />}>
        {!data ? (
          q.isError && (
            <ErrorState
              error={q.error}
              message={errorMessage(q.error, words.loadFailed)}
              onRetry={() => void q.refetch()}
            />
          )
        ) : (
          <div className="grid min-w-0 gap-3">
            <Segmented
              label={words.lists}
              value={list}
              onChange={(v) => setList(v as WordList)}
              options={lists.map((l) => ({ value: l, label: words.counted(words.list[l], data[l]?.length ?? 0) }))}
              className="w-full sm:max-w-md"
            />
            {/* Words left, the button right: what the list shown does, and the one way to add to any of them. */}
            <div className="flex items-center justify-between gap-3">
              <p id="words-list-help" className="min-w-0 text-xs text-pretty text-muted-foreground">
                {words.help[list]}
              </p>
              {may && <AddButton onClick={() => setAdding(true)}>{words.add}</AddButton>}
            </div>
            <Swap on={list}>
              <div className="grid min-w-0 gap-2">
                <List
                  key={list}
                  list={list}
                  lists={lists}
                  entries={data[list] ?? []}
                  may={may}
                  busy={change.isPending}
                  onMove={move}
                  onRemove={remove}
                />
              </div>
            </Swap>
          </div>
        )}
      </Arrive>
      {adding && data && (
        <AddWords tenant={tenant} lists={lists} initial={list} onAdded={setList} onClose={() => setAdding(false)} />
      )}
    </div>
  )
}

// What the filter does now, with the way to the setting, and the words that apply beside the lists.
function Now({ tenant, data }: { tenant: string | undefined; data: ModerationWords | undefined }) {
  const { path } = useAdminPaths()
  const site = useSiteSettings(!tenant)
  const own = useTenantSettings(tenant ?? '', !!tenant)
  const value = tenant
    ? own.data?.settings.find((s) => s.key === KEY)?.effective
    : site.data?.settings.find((s) => s.key === KEY)?.site.value
  const mode = value === 'refuse' || value === 'flag' || value === 'off' ? value : null
  return (
    <Reveal open={!!data || mode !== null}>
      <div className={`grid gap-1 rounded-lg border bg-muted/40 px-4 py-3 text-sm ${CARD_EDGE}`}>
        {mode && (
          <p data-slot="words-mode">
            {words.mode[mode]}{' '}
            <Link
              to={`${path('settings', groupOfKey(KEY))}?category=moderation`}
              className="underline underline-offset-4 touch-hit"
            >
              {words.setting}
            </Link>
          </p>
        )}
        {data && (
          <p className="text-muted-foreground">
            {words.builtin(data.builtin)}
            {data.site &&
              data.site.refuse + data.site.flag > 0 &&
              `${t.fmt.sentences('', words.site(data.site.refuse + data.site.flag))}`}
          </p>
        )}
      </div>
    </Reveal>
  )
}

function List({
  list,
  lists,
  entries,
  may,
  busy,
  onMove,
  onRemove,
}: {
  list: WordList
  lists: readonly WordList[]
  entries: readonly string[]
  may: boolean
  busy: boolean
  onMove: (word: string, to: WordList) => void
  onRemove: (word: string, from: WordList) => void
}) {
  const view = useListView()
  if (entries.length === 0)
    return <p className="pb-fade py-8 text-center text-sm text-muted-foreground">{words.empty}</p>
  const rows = entries.map((word) => ({
    key: word,
    words: [word],
    node: (
      <>
        <span className="min-w-0 flex-1 py-1 text-sm break-words select-text">{word}</span>
        {may && (
          <RowMenu
            label={words.actions(word)}
            actions={[
              ...lists
                .filter((to) => to !== list)
                .map((to) => ({
                  label: words.moveTo(words.list[to]),
                  onSelect: () => onMove(word, to),
                  disabled: busy,
                })),
              { label: words.remove, onSelect: () => onRemove(word, list), disabled: busy, destructive: true },
            ]}
          />
        )}
      </>
    ),
  }))
  return (
    <LongList
      rows={rows}
      view={view}
      search={words.search}
      none={words.none}
      all={words.viewAll}
      labelledBy="words-list-help"
    />
  )
}

function AddWords({
  tenant,
  lists,
  initial,
  onAdded,
  onClose,
}: {
  tenant: string | undefined
  lists: readonly WordList[]
  initial: WordList
  // The list words went into: it is the one shown.
  onAdded: (list: WordList) => void
  onClose: () => void
}) {
  const change = useWordsChange(tenant)
  const own = useOwnToast()
  const [list, setList] = useState(initial)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [skipped, setSkipped] = useState<ModerationWordsChanged['changed'] | null>(null)
  const typed = linesOf(text)

  const submit = () => {
    setError('')
    setSkipped(null)
    if (typed.length > AT_ONCE) return setError(words.tooMany(AT_ONCE))
    change.mutate(
      { list, add: typed },
      {
        onSuccess: (r) => {
          const c = r.changed
          onAdded(list)
          if (c.added + c.moved + c.present > 0) own.success(words.added(c.added, c.moved, c.present))
          if (c.skippedCount === 0) return onClose()
          // What was added is taken out of the field; what was not stays, to be corrected.
          const there = new Set((r[list] ?? []).map((w) => w.toLowerCase()))
          const left =
            c.skippedCount === c.skipped.length
              ? c.skipped.map((s) => s.word)
              : typed.filter((w) => !there.has(w.toLowerCase()))
          setText(left.join('\n'))
          setSkipped(c)
        },
        onError: (e) => setError(t.fmt.labeled(words.changeFailed, failureText(e))),
      },
    )
  }

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={words.addTitle}
      description={words.addHelp}
      cancel={words.cancel}
      submit={words.submit}
      busy={change.isPending}
      disabled={typed.length === 0}
      onSubmit={submit}
      error={error}
      slot="words-add"
    >
      <div className="grid gap-1.5">
        <Label htmlFor="words-add-list">{words.listLabel}</Label>
        <NativeSelect id="words-add-list" value={list} onChange={(e) => setList(e.target.value as WordList)}>
          {lists.map((l) => (
            <option key={l} value={l}>
              {words.list[l]}
            </option>
          ))}
        </NativeSelect>
        <p className="text-xs text-muted-foreground">{words.help[list]}</p>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="words-add-text">{words.wordsLabel}</Label>
        <Textarea
          id="words-add-text"
          rows={6}
          // As high as six lines from the start, and it scrolls inside: a paste of a thousand lines keeps the sheet's size.
          className="field-sizing-fixed resize-none"
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoFocus
        />
        <p className="text-xs text-muted-foreground" aria-live="polite" data-slot="words-typed">
          {words.typed(typed.length)}
        </p>
      </div>
      <Reveal open={!!skipped}>
        {skipped && (
          <div role="status" className="grid gap-1 text-sm" data-slot="words-skipped">
            <p>{words.skipped(skipped.skippedCount)}</p>
            <ul className="grid gap-0.5 text-muted-foreground">
              {skipped.skipped.map((s, i) => (
                <li key={i} className="break-words">
                  {s.word} · {words.reason[s.reason]}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Reveal>
    </FormDialog>
  )
}
