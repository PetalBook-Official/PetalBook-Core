// The role chosen in a form: a field like a select, with the mark of each role before its name. A role that may not be
// given stays in the list and says why (a native select cannot).

import { ChoiceMenu } from '@/components/sharing/GeneralSelect'
import { tr } from '@/i18n/roles'
import { tp } from '@/i18n/people'
import type { RoleOption } from './csvImport'
import { markOf } from './RoleMenu'

export function RoleField({
  id,
  label = tp.role,
  value,
  options,
  onChange,
}: {
  id: string
  // What the field is of, for a screen reader; the value is added.
  label?: string
  value: string
  options: readonly RoleOption[]
  onChange: (role: string) => void
}) {
  return (
    <ChoiceMenu
      slot="role-field"
      id={id}
      label={label}
      value={value}
      choices={options.map((o) => ({
        value: o.value,
        icon: o.icon ?? markOf(o.value),
        name: o.label,
        why: o.disabled ? (o.title ?? tr.space.notAssignable) : undefined,
      }))}
      busy={false}
      spin={false}
      align="start"
      marked
      field
      onChange={onChange}
    />
  )
}
