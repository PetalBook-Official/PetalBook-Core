import { useId, useState } from 'react'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Reveal } from '@/components/ui/motion'
import { NativeSelect } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { tt } from '@/i18n/tenants'
import { ALL, AT_SHOWN, MAX_TYPES, PRESETS } from '@/lib/fileTypes'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { typeWords } from '@/lib/typeWords'
import { cleanEntries, listOf, type Entries } from './attachmentTypesList'

const ts = tt.settings.types
const GROUPS = Object.keys(ts.groups) as (keyof typeof ts.groups)[]

type Choice = 'all' | 'shown' | 'own'

const choiceOf = (value: readonly string[]): Choice =>
  value.includes(ALL) ? 'all' : value.length === 1 && value[0] === AT_SHOWN ? 'shown' : 'own'

/** The value of `attachments.types` at one layer: a menu of three, and the own list in a dialog. */
export function AttachmentTypesValue({
  value,
  disabled,
  label,
  looser,
  onChange,
}: {
  value: unknown
  disabled: boolean
  label: string
  // Under "stricter only": whether a list holds something the layer above does not.
  looser?: (v: unknown) => boolean
  onChange: (v: string[]) => void
}) {
  const list = Array.isArray(value) ? (value as string[]) : [AT_SHOWN]
  const choice = choiceOf(list)
  const [open, setOpen] = useState(false)
  // Each opening of the dialog starts from the list as it is: what was canceled is gone.
  const [opening, setOpening] = useState(0)
  const edit = () => {
    setOpening((n) => n + 1)
    setOpen(true)
  }
  const pick = (to: Choice) => {
    if (to === 'own') edit()
    else onChange(to === 'all' ? [ALL] : [AT_SHOWN])
  }
  const blocked = (to: string[]) => looser?.(to) === true
  return (
    <div className="grid min-w-0 gap-2" data-slot="attachment-types">
      <NativeSelect
        className="h-10 w-full lg:h-8"
        aria-label={label}
        disabled={disabled}
        value={choice}
        onChange={(e) => pick(e.target.value as Choice)}
      >
        <option value="all" disabled={blocked([ALL])}>
          {ts.all}
        </option>
        <option value="shown" disabled={blocked([AT_SHOWN])}>
          {ts.shown}
        </option>
        <option value="own">{ts.own}</option>
      </NativeSelect>
      <Reveal open={choice === 'shown'}>
        {choice === 'shown' && <p className="text-xs text-muted-foreground">{ts.shownHelp}</p>}
      </Reveal>
      <Reveal open={choice === 'own'}>
        {choice === 'own' && (
          <div className="grid justify-items-start gap-2">
            <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]" data-slot="types-summary">
              {typeWords(list).replace(/^./, (c) => c.toUpperCase())}
            </p>
            <Button variant="outline" size="sm" disabled={disabled} onClick={edit}>
              {ts.edit}
            </Button>
          </div>
        )}
      </Reveal>
      <AttachmentTypesDialog
        key={opening}
        open={open}
        onOpenChange={setOpen}
        value={list.includes(ALL) ? [AT_SHOWN] : list}
        looser={looser}
        onDone={onChange}
      />
    </div>
  )
}

/** The own list: a box for each group, and one text for the extensions. */
export function AttachmentTypesDialog({
  open,
  onOpenChange,
  value,
  looser,
  onDone,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  value: readonly string[]
  looser?: (v: unknown) => boolean
  onDone: (v: string[]) => void
}) {
  const [shown, setShown] = useState(value.includes(AT_SHOWN))
  const [text, setText] = useState(() => value.filter((e) => e !== AT_SHOWN).join(', '))
  const id = useId()
  const entries: Entries = cleanEntries(text)
  const chosen = listOf(shown, entries.exts)
  const beyond = looser ? entries.exts.filter((e) => looser([e])) : []
  const problem = entries.wrong
    ? entries.wrong.use
      ? ts.useLast(entries.wrong.entry, entries.wrong.use)
      : ts.wrong(entries.wrong.entry)
    : beyond.length
      ? ts.looser(beyond.join(', '))
      : chosen.length > MAX_TYPES
        ? ts.tooMany(MAX_TYPES)
        : ''
  const empty = chosen.length === 0
  const toggle = (group: readonly string[], on: boolean) => {
    const rest = entries.exts.filter((e) => !group.includes(e))
    setText([...rest, ...(on ? group.filter((e) => !looser?.([e])) : [])].join(', '))
  }
  const blockedShown = !shown && looser?.([AT_SHOWN]) === true
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={ts.own}
      description={ts.dialogHelp}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {ts.cancel}
          </Button>
          <Button
            disabled={!!problem || empty}
            onClick={() => {
              onDone(chosen)
              onOpenChange(false)
            }}
          >
            {ts.done}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 pb-1" data-slot="types-dialog">
        <div className="grid">
          <label className={`${CHECK_LABEL} min-h-11 gap-x-3 text-sm`}>
            <Checkbox
              className={CHECK_LINE}
              checked={shown}
              disabled={blockedShown}
              onChange={(e) => setShown(e.target.checked)}
            />
            <span className={blockedShown ? 'text-muted-foreground' : undefined}>{ts.everything}</span>
          </label>
          {GROUPS.map((g) => {
            const group = PRESETS[g]
            const had = group.filter((e) => entries.exts.includes(e)).length
            const offered = group.filter((e) => !looser?.([e]))
            const all = had > 0 && had >= offered.length
            const blocked = offered.length === 0 && had === 0
            return (
              <label key={g} className={`${CHECK_LABEL} min-h-11 gap-x-3 py-1.5 text-sm`}>
                <Checkbox
                  className={CHECK_LINE}
                  checked={all && had === group.length}
                  indeterminate={had > 0 && had < group.length}
                  disabled={blocked}
                  onChange={() => toggle(group, !all)}
                />
                <span className="min-w-0">
                  <span className={blocked ? 'text-muted-foreground' : undefined}>{ts.groups[g]}</span>
                  <span className="block text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    {group.map((e) => `.${e}`).join(' ')}
                  </span>
                </span>
              </label>
            )
          })}
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={id}>{ts.others}</Label>
          <Textarea
            id={id}
            rows={3}
            className="max-h-40 w-full overflow-y-auto"
            aria-describedby={`${id}-help`}
            aria-invalid={problem ? true : undefined}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => {
              if (!entries.wrong) setText(entries.exts.join(', '))
            }}
          />
          <p id={`${id}-help`} className="text-xs text-muted-foreground">
            {ts.othersHelp}
          </p>
          <Reveal open={!!problem || empty}>
            <p role="alert" className="text-sm break-words text-destructive">
              {problem || (empty ? ts.none : '')}
            </p>
          </Reveal>
        </div>
      </div>
    </ResponsiveDialog>
  )
}
