import { useId, useState } from 'react'
import { Link } from 'react-router'
import { ChevronRight, Clock, FileText, X } from 'lucide-react'
import type { Todo, TodoChange } from '@/api/types'
import { FormDialog } from '@/components/people/FormDialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Reveal } from '@/components/ui/motion'
import { Textarea } from '@/components/ui/textarea'
import { ttd } from '@/i18n/todos'
import {
  CHECK_LABEL,
  CHECK_LINE,
  ROW,
  ROW_ICON,
  ROW_LINK,
  ROW_LIST_OUT,
  ROW_SECOND,
  ROW_TITLE,
  ROW_TWO,
} from '@/lib/listRow'
import { known } from '@/lib/known'
import { choiceOf, hasPassed, reminderDraft, repeatWith } from '@/lib/reminderDraft'
import { repeatText } from '@/lib/repeatText'
import { remindsHere } from '@/lib/reminders'
import { useTodoEmail } from '@/lib/todoPrefs'
import { browserZone, whenText, zoneName } from '@/lib/todoTime'
import { spaceUrls } from '@/lib/urls'
import { ReminderFields } from './ReminderFields'
import { withEmail } from './ReminderPicker'

export const MAX_TITLE = 200

// A to-do to edit: its text, its page, its reminder and whether it is done. It is mounted while it is open, so it begins with
// what the to-do is then, and sends only what became another. The picker opens in it, under the line that says the reminder.
export function TodoDialog({
  todo,
  busy,
  error,
  onClose,
  onSave,
  onRemove,
}: {
  todo: Todo
  busy: boolean
  error: string
  onClose: () => void
  onSave: (change: TodoChange) => void
  onRemove: () => void
}) {
  const id = useId()
  const remembered = useTodoEmail()
  const [title, setTitle] = useState(todo.title)
  const [done, setDone] = useState(todo.done !== null)
  const [draft, setDraft] = useState(() => reminderDraft(todo.remindAt ? todo : null, remembered))
  // Whether it has a time; and whether anything of it was touched.
  const [timed, setTimed] = useState(todo.remindAt !== null)
  const [touched, setTouched] = useState(false)
  const [open, setOpen] = useState(false)
  const [problem, setProblem] = useState('')

  const page = todo.access === 'ok' && todo.space && todo.page ? spaceUrls(todo.space.id).page(todo.page) : ''
  const allowed = known(todo.emailAllowed)
  const choice = choiceOf(draft, todo)
  const said = () => {
    if (!timed) return ttd.form.none
    if ('problem' in choice) return choice.problem
    const rule = repeatWith(choice, todo.repeat)
    return [
      whenText(Date.parse(choice.remindAt), draft.now, choice.tz),
      choice.tz !== browserZone() && zoneName(choice.tz),
      rule && repeatText(rule),
      allowed === 'on' && choice.email && ttd.form.email,
    ]
      .filter(Boolean)
      .join('\u00a0· ')
  }

  const save = () => {
    const text = title.trim().replace(/\s*\n\s*/g, ' ')
    if (text === '' && !page) return setProblem(ttd.form.needText)
    if ([...text].length > MAX_TITLE) return setProblem(ttd.add.tooLong)
    const change: TodoChange = {}
    if (text !== todo.title) change.title = text
    if (done !== (todo.done !== null)) change.done = done
    if (!timed) {
      if (todo.remindAt) change.remindAt = null
    } else if (touched) {
      if ('problem' in choice) return setProblem(choice.problem)
      const { remindAt, tz, repeat, passed, email } = withEmail(choice, allowed)
      if (email !== todo.email) change.email = email
      if (repeat !== undefined || !todo.remindAt || Date.parse(remindAt) !== Date.parse(todo.remindAt)) {
        if (hasPassed(choice)) return setProblem(ttd.picker.pastTime)
        Object.assign(change, {
          remindAt,
          tz,
          ...(repeat === undefined ? {} : { repeat }),
          ...(passed ? { passed } : {}),
        })
        // A new time opens a finished one again, unless the person says otherwise.
        if (done && todo.done !== null) change.done = true
      }
    }
    if (Object.keys(change).length === 0) return onClose()
    onSave({ ...change, rev: todo.rev })
  }
  const touch = () => {
    setProblem('')
    setTouched(true)
  }

  return (
    <FormDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={ttd.form.title}
      cancel={ttd.form.cancel}
      submit={ttd.form.save}
      busy={busy}
      onSubmit={save}
      error={problem || error}
      slot="todo-form"
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor={`${id}-text`}>{ttd.form.text}</Label>
        <Textarea
          id={`${id}-text`}
          rows={1}
          value={title}
          placeholder={page ? (todo.pageTitle ?? '') : undefined}
          aria-describedby={page ? `${id}-help` : undefined}
          enterKeyHint="done"
          onChange={(e) => {
            setProblem('')
            setTitle(e.target.value)
          }}
          // One line, however long: Enter saves.
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            e.preventDefault()
            e.currentTarget.form?.requestSubmit()
          }}
          className="min-h-9 resize-none"
        />
        {page && (
          <p id={`${id}-help`} className="text-xs text-muted-foreground">
            {ttd.form.ofPage}
          </p>
        )}
      </div>
      {page && (
        <div className={`${ROW} ${ROW_TWO} ${ROW_LIST_OUT}`}>
          <Link to={page} onClick={onClose} title={ttd.row.open} className={ROW_LINK} data-slot="todo-page">
            <span className={ROW_ICON}>
              <FileText aria-hidden="true" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className={ROW_TITLE}>{todo.pageTitle || ttd.row.untitled}</span>
              <span className={ROW_SECOND}>{todo.space!.name}</span>
            </span>
            <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          </Link>
        </div>
      )}
      {todo.access !== 'ok' && <p className="text-xs text-muted-foreground">{ttd.row.gone}</p>}
      {remindsHere() && (
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="text-sm leading-none font-medium">{ttd.form.reminder}</span>
          <div className="flex items-start gap-1">
            <Button
              type="button"
              variant="outline"
              aria-expanded={open}
              aria-controls={`${id}-reminder`}
              data-slot="todo-reminder"
              onClick={() => {
                if (!timed) {
                  setTimed(true)
                  touch()
                }
                setOpen(!open)
              }}
              className="min-w-0 flex-1 justify-start text-left font-normal"
            >
              <Clock aria-hidden="true" className="text-muted-foreground" />
              <span className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${timed ? '' : 'text-muted-foreground'}`}>
                {said()}
              </span>
              <ChevronRight
                aria-hidden="true"
                className={`text-muted-foreground transition-transform duration-base ease-move ${open ? 'rotate-90' : ''}`}
              />
            </Button>
            {timed && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={ttd.picker.clear}
                title={ttd.picker.clear}
                onClick={() => {
                  setProblem('')
                  setTimed(false)
                  setOpen(false)
                }}
              >
                <X aria-hidden="true" />
              </Button>
            )}
          </div>
          <Reveal open={open}>
            <div id={`${id}-reminder`} className="pt-2">
              <ReminderFields
                draft={draft}
                current={todo}
                emailAllowed={allowed}
                emailOffBy={todo.emailOffBy}
                busy={busy}
                onDraft={(change) => {
                  touch()
                  setDraft((d) => ({ ...d, ...change }))
                }}
              />
            </div>
          </Reveal>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className={`${CHECK_LABEL} min-w-0 cursor-pointer gap-x-2 text-sm touch-hit-y`}>
          <Checkbox className={CHECK_LINE} checked={done} onChange={(e) => setDone(e.target.checked)} />
          <span>{ttd.form.done}</span>
        </label>
        <Button type="button" variant="destructive" disabled={busy} onClick={onRemove}>
          {ttd.form.remove}
        </Button>
      </div>
    </FormDialog>
  )
}
