// The box "Save shared content": the text, which can be changed, the link, a row for each file, "Save to", and what does
// not fit. What is changed here is kept in the item's journal; nothing goes anywhere before Save.

import { useCallback, useState } from 'react'
import { FormMessage } from '@/components/auth/Field'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { Button } from '@/components/ui/button'
import { Reveal, Steps } from '@/components/ui/motion'
import { useQuestion } from '@/components/ui/question'
import { t } from '@/i18n'
import { tsi } from '@/i18n/sharedIn'
import { formatBytes } from '@/lib/bytes'
import { setJournal } from '@/lib/sharedBox'
import { misfitOf, pendingOf, pressSave, readJournal, textOf, type Journal, type Why } from '@/lib/sharedSaver'
import { baseText, isPicture, kindOf, linkOf } from '@/lib/sharedIn'
import { available, fileMisfit, firstChoice, remember, startsWith, textMisfit, type Places } from '@/lib/shareTo'
import { sharedFileAddress, type SharedItem, type ShareTo } from '@/lib/shell'
import { NoteRows, NoteText } from './NoteForm'
import { FolderChoice, placeName, SaveTo } from './SaveTo'

export interface Sending {
  id: string
  at: number
  of: number
  fraction: number
}

// A shell's limits (apps.md §7.11).
const ITEM_FILES = 20
const OUTBOX_FILE = 100 * 1024 * 1024

export function SharedBoxDialog({
  item,
  places,
  person,
  at,
  of,
  sending,
  full,
  busyElsewhere,
  save,
  stop,
  onNext,
  onDelete,
  onOpenDrop,
}: {
  item: SharedItem
  places: Places
  person: string | null
  // Which of how many.
  at: number
  of: number
  sending: Sending | null
  // The device had no room for its journal.
  full: boolean
  busyElsewhere: boolean
  save: () => Promise<void>
  stop: () => void
  onNext: () => void
  onDelete: () => void
  onOpenDrop: () => void
}) {
  // The list of folders is one step in, and belongs to its item.
  const [choosing, setChoosing] = useState<string | null>(null)
  const folders = choosing === item.id
  const [noRoom, setNoRoom] = useState(false)
  const { ask, question } = useQuestion()
  // The box opens by itself: it takes the focus as a whole, so no keyboard comes up and no button looks pressed.
  const rest = useCallback((el: HTMLDivElement | null) => el?.focus({ preventScroll: true }), [])

  const journal = readJournal(item.id)
  const to = journal.to ?? startsWith(item, person, places)
  const came = baseText(item)
  const text = journal.text ?? came
  const view: Journal = { ...journal, to }
  const pending = pendingOf(item, view)
  const busy = sending !== null

  // Any change holds the item until Save is pressed.
  const change = (update: (j: Journal) => Journal) => {
    try {
      setJournal(item.id, (j) => ({
        ...update(j),
        go: false,
        why: j.why?.is === 'maybe' ? j.why : { is: 'held' },
      }))
      setNoRoom(false)
    } catch {
      setNoRoom(true)
    }
  }

  const problems = new Map(pending.map((el) => [el, misfitOf(item, view, el, places)]))
  const canSave =
    !busy && !busyElsewhere && !!to && pending.length > 0 && [...problems.values()].every((why) => why === null)
  const onSave = () => {
    if (!canSave) return
    try {
      setJournal(item.id, (j) => pressSave({ ...j, to }))
    } catch {
      return setNoRoom(true)
    }
    remember(person, kindOf(item), to)
    void save()
  }

  const nameOfFile = (el: string) => item.files.find((f) => String(f.n) === el)?.name ?? ''
  const sizeOfFile = (el: string) => formatBytes(item.files.find((f) => String(f.n) === el)?.size ?? 0)
  const whereOf = (el: string) => journal.alt?.[el] ?? to
  const words = (why: Why): string => {
    const where = why.el === undefined ? to : whereOf(why.el)
    switch (why.is) {
      case 'too_large': {
        const max = where?.kind === 'drop' ? places.drop?.maxFile : places.maxFile
        const say = where?.kind === 'drop' ? tsi.tooLargeDrop : tsi.tooLargeSpace
        return max === undefined && why.said
          ? why.said
          : say(nameOfFile(why.el!), sizeOfFile(why.el!), formatBytes(max ?? 0))
      }
      case 'text_long':
        return tsi.textLong
      case 'empty':
        return tsi.empty(nameOfFile(why.el!))
      case 'type':
        return tsi.type(nameOfFile(why.el!))
      case 'unreadable':
        return tsi.unreadable(nameOfFile(why.el!))
      case 'no_drop':
        return tsi.noDrop
      case 'gone_space':
        return tsi.spaceGone
      case 'folder_gone':
        return tsi.folderGone(why.said ?? '')
      case 'page_gone':
        return tsi.pageGone
      case 'drop_full': {
        const there = Object.entries(journal.where ?? {}).filter(([, w]) => w.to.kind === 'drop').length
        const all = there + pending.length
        return there ? `${tsi.dropFull} ${tsi.someArrived(there, all)}` : tsi.dropFull
      }
      case 'maybe':
        return tsi.maybe((why.at ?? to) ? placeName((why.at ?? to)!, places.spaces) : '')
      case 'refused':
        return why.said ? t.fmt.labeled(t.capture.failed, why.said) : t.capture.failed
      case 'storage':
        return tsi.deviceFull
      case 'nothing':
        return tsi.nothing
      default:
        return ''
    }
  }

  // What the saving said that no row says by itself.
  const why = journal.why
  const onRow = why?.el !== undefined && pending.includes(why.el)
  const message =
    noRoom || full
      ? tsi.deviceFull
      : why && !onRow
        ? words(why)
        : to && !available(to, places)
          ? words({ is: to.kind === 'drop' ? 'no_drop' : 'gone_space' })
          : ''

  // What does not fit is said at its row, with the way to put that part in the other place where it fits there.
  const misfit = (el: string) => {
    const found = problems.get(el)
    const problem = found && !['choose', 'no_drop', 'gone_space'].includes(found.is) ? found : null
    const said = problem ?? (why?.el === el && !['choose', 'no_drop', 'gone_space'].includes(why.is) ? why : null)
    if (!said) return null
    const here = whereOf(el)
    const other: ShareTo | undefined =
      here?.kind === 'drop'
        ? firstChoice('text', { ...places, drop: null })
        : places.drop
          ? { kind: 'drop' }
          : undefined
    const file = item.files.find((f) => String(f.n) === el)
    const fits =
      other && (file ? fileMisfit(file, other, places) === null : textMisfit(textOf(item, view), other) === null)
    return (
      <div className="flex flex-col items-start gap-1.5 pt-1" data-slot="shared-misfit">
        <p className="text-xs text-destructive" role="alert">
          {/* (Where no other place takes it either, the way on is to leave it out.) */}
          {!fits && file && pending.length > 1 ? tsi.removeToSave(words(said)) : words(said)}
        </p>
        {fits && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => change((j) => ({ ...j, alt: { ...j.alt, [el]: other } }))}
          >
            {other.kind === 'drop' ? tsi.toDrop : tsi.toInbox}
          </Button>
        )}
      </div>
    )
  }
  const elsewhere = (el: string) => {
    const there = journal.alt?.[el]
    return there && <p className="text-xs text-muted-foreground">{tsi.goesTo(placeName(there, places.spaces))}</p>
  }

  const showsText = !journal.gone?.t && (item.files.length === 0 || came !== '' || item.url !== undefined)
  const link = journal.gone?.t ? null : linkOf(item, text)
  const files = pending.filter((el) => el !== 't')
  const percent = sending && sending.of ? Math.round(((sending.at + sending.fraction) / sending.of) * 100) : 0

  const remove = async () => {
    if (await ask(tsi.deleteQuestion)) onDelete()
  }

  return (
    <ResponsiveDialog
      open
      busy={busy}
      onOpenChange={(open) => !open && (folders ? setChoosing(null) : onNext())}
      title={folders ? tsi.folders.title : tsi.title}
      description={!folders && of > 1 ? tsi.position(at + 1, of) : undefined}
      footer={
        folders ? (
          <Button type="button" variant="outline" onClick={() => setChoosing(null)}>
            {tsi.folders.back}
          </Button>
        ) : (
          <>
            <Button
              type="button"
              variant="ghost"
              className="mr-auto text-destructive hover:text-destructive"
              disabled={busy}
              onClick={() => void remove()}
            >
              {tsi.delete}
            </Button>
            <Button type="button" variant="outline" onClick={busy ? stop : onNext}>
              {busy ? tsi.stop : tsi.notNow}
            </Button>
            <Button type="button" busy={busy && `${percent}%`} disabled={!canSave} onClick={onSave}>
              {tsi.save}
            </Button>
          </>
        )
      }
    >
      {question}
      <div ref={rest} tabIndex={-1} className="py-0.75 outline-none" data-slot="shared-box">
        <Steps step={folders ? 'folders' : item.id} depth={folders ? 1 : 0} className="flex min-w-0 flex-col">
          {folders ? (
            <div key="folders">
              <FolderChoice
                places={places}
                value={to}
                onChoose={(next) => {
                  change((j) => ({ ...j, to: next, alt: undefined }))
                  setChoosing(null)
                }}
              />
            </div>
          ) : (
            <div key={item.id} className="flex min-w-0 flex-col gap-3">
              <Reveal open={message !== ''}>
                <div className="flex flex-col items-start gap-2">
                  <FormMessage>{message}</FormMessage>
                  {why?.is === 'drop_full' && (
                    <Button type="button" variant="outline" onClick={onOpenDrop}>
                      {tsi.openDrop}
                    </Button>
                  )}
                </div>
              </Reveal>
              {showsText && (
                <div>
                  <NoteText
                    value={text}
                    readOnly={busy}
                    onChange={(e) => change((j) => ({ ...j, text: e.target.value }))}
                    onSave={onSave}
                    placeholder={tsi.addText}
                    aria-label={tsi.textLabel}
                  />
                  {elsewhere('t')}
                </div>
              )}
              {!journal.gone?.t && <Reveal open={!!problems.get('t') || why?.el === 't'}>{misfit('t')}</Reveal>}
              {link && (
                <div className="min-w-0 rounded-lg bg-muted/50 px-3 py-2 text-sm" data-slot="shared-link">
                  {link.title && <p className="line-clamp-2 break-words">{link.title}</p>}
                  <p className="line-clamp-2 text-xs wrap-anywhere text-muted-foreground">{link.url}</p>
                </div>
              )}
              <Reveal open={files.length > 0}>
                <NoteRows
                  label={t.capture.imagesLabel}
                  removeLabel={tsi.remove}
                  disabled={busy}
                  onRemove={(el) => change((j) => ({ ...j, gone: { ...j.gone, [el]: 'dropped' } }))}
                  files={files.map((el) => {
                    const file = item.files.find((f) => String(f.n) === el)!
                    return {
                      key: el,
                      name: file.name,
                      // (Only an <img> draws what another app gave.)
                      picture:
                        isPicture(file) && !file.type.includes('svg') ? sharedFileAddress(item.id, file.n) : undefined,
                      detail: (
                        <>
                          <p className="text-xs text-muted-foreground">{formatBytes(file.size)}</p>
                          {elsewhere(el)}
                          {misfit(el)}
                        </>
                      ),
                    }
                  })}
                />
              </Reveal>
              {item.refused && (
                <ul className="flex flex-col gap-1 text-xs text-muted-foreground" data-slot="shared-refused">
                  {item.refused.map((r, i) => (
                    <li key={i} className="break-words">
                      {r.why === 'too_many'
                        ? tsi.tooMany(ITEM_FILES)
                        : r.why === 'too_large'
                          ? tsi.notTaken(r.name, formatBytes(OUTBOX_FILE))
                          : tsi.unreadable(r.name)}
                    </li>
                  ))}
                </ul>
              )}
              <SaveTo
                value={to}
                places={places}
                person={person}
                disabled={busy}
                onChange={(next) => change((j) => ({ ...j, to: next, alt: undefined }))}
                onChooseFolder={() => setChoosing(item.id)}
              />
            </div>
          )}
        </Steps>
      </div>
    </ResponsiveDialog>
  )
}
