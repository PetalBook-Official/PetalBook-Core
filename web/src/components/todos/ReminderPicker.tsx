import { useId, useState } from 'react'
import { FormNotice } from '@/components/auth/Field'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { Button } from '@/components/ui/button'
import { ttd } from '@/i18n/todos'
import { isOn } from '@/lib/known'
import { choiceOf, hasPassed, reminderDraft, type ReminderChoice, type ReminderDraft } from '@/lib/reminderDraft'
import { setTodoEmail, useTodoEmail } from '@/lib/todoPrefs'
import { ReminderFields, type ReminderFieldsProps } from './ReminderFields'

export type { ReminderChoice }

export interface ReminderPickerProps extends Pick<
  ReminderFieldsProps,
  'dates' | 'current' | 'emailAllowed' | 'emailOffBy' | 'busy'
> {
  open: boolean
  onOpenChange: (open: boolean) => void
  error?: string
  onSubmit: (choice: ReminderChoice) => void
  // Takes the reminder off; offered where there is one.
  onClear?: () => void
}

/** What is chosen last is what the next reminder starts with, only where the choice was shown; where email is off, none is asked for. */
export function withEmail(choice: ReminderChoice, allowed: ReminderFieldsProps['emailAllowed']): ReminderChoice {
  if (isOn(allowed)) setTodoEmail(choice.email)
  return { ...choice, email: allowed !== 'off' && choice.email }
}

// The picker of a reminder alone: for a to-do's time in the list, a new to-do and a page. A quick pick sets it at once. What
// was entered is dropped as it closes, so each opening starts from the clock and the to-do as they are then.
export function ReminderPicker(props: ReminderPickerProps) {
  return props.open ? <Picker {...props} /> : null
}

function Picker({
  open,
  onOpenChange,
  error,
  onSubmit,
  onClear,
  current,
  emailAllowed,
  busy,
  ...rest
}: ReminderPickerProps) {
  const id = useId()
  const remembered = useTodoEmail()
  const [draft, setDraft] = useState(() => reminderDraft(current, remembered))
  const [problem, setProblem] = useState('')
  const submit = (d: ReminderDraft) => {
    const choice = choiceOf(d, current)
    if ('problem' in choice) return setProblem(choice.problem)
    if (hasPassed(choice.remindAt)) return setProblem(ttd.picker.pastTime)
    setProblem('')
    onSubmit(withEmail(choice, emailAllowed))
  }
  return (
    <ResponsiveDialog
      open={open}
      busy={busy}
      onOpenChange={(next) => !busy && onOpenChange(next)}
      title={ttd.picker.title}
      footer={
        <>
          {current?.remindAt && onClear && (
            <Button type="button" variant="ghost" disabled={busy} onClick={onClear} className="sm:mr-auto">
              {ttd.picker.clear}
            </Button>
          )}
          <Button type="button" variant="outline" disabled={busy} onClick={() => onOpenChange(false)}>
            {ttd.picker.cancel}
          </Button>
          <Button type="submit" form={id} busy={busy} data-slot="reminder-set">
            {ttd.picker.set}
          </Button>
        </>
      }
    >
      <form
        id={id}
        className="flex flex-col gap-3 py-1"
        onSubmit={(e) => {
          e.preventDefault()
          // (A page's own form may be around it for React.)
          e.stopPropagation()
          if (!busy) submit(draft)
        }}
      >
        <ReminderFields
          {...rest}
          current={current}
          emailAllowed={emailAllowed}
          busy={busy}
          draft={draft}
          onDraft={(change) => {
            setProblem('')
            setDraft((d) => ({ ...d, ...change }))
          }}
          onQuick={submit}
        />
        <FormNotice>{problem || error || ''}</FormNotice>
      </form>
    </ResponsiveDialog>
  )
}
