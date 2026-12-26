import { useId, useState } from 'react'
import type { IpFieldName } from '@/api/types'
import { FormDialog } from '@/components/people/FormDialog'
import { SettingsRow } from '@/components/settings/SettingsParts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { tip } from '@/i18n/ipPlaces'
import { BlockError, BlockPart } from '../settings/Changed'
import { partId, type Control } from './control'

const tp = tip.panel
const GROUPS: { id: 'place' | 'network' | 'marks'; fields: IpFieldName[] }[] = [
  { id: 'place', fields: ['country', 'region', 'city', 'postalCode', 'latitude', 'longitude', 'timezone'] },
  { id: 'network', fields: ['asn', 'name', 'domain', 'type', 'hostname', 'service'] },
  { id: 'marks', fields: ['hosting', 'vpn', 'proxy', 'tor', 'relay', 'mobile', 'satellite', 'anycast'] },
]
const nameOf = (f: IpFieldName) =>
  (tp.fieldNames as Record<string, string>)[f] ?? (tip.marks as Record<string, string>)[f]

// Where the values are in the JSON of a custom source: found by themselves, or given in a dialog, which puts them into
// the draft of the page. A stored '' says not to look for a field; only the API sets one, and it stays until the field is
// edited.
export function FieldPaths({ c }: { c: Control }) {
  const [open, setOpen] = useState(false)
  const count = Object.keys(c.v.fields).length
  return (
    <BlockPart id={partId('online.fields')}>
      <SettingsRow title={tp.fields} changed={c.changed('online.fields')} inline>
        <div className="flex flex-wrap items-center justify-end gap-3">
          <span className="text-sm text-muted-foreground" data-slot="fields-summary">
            {count ? tp.fieldsSet(count) : tp.fieldsAuto}
          </span>
          <Button
            type="button"
            variant="outline"
            className="touch-hit-y"
            aria-label={`${tp.edit}: ${tp.fields}`}
            disabled={c.disabled}
            onClick={(e) => {
              // Not every browser focuses a button that is clicked, and the dialog gives focus back to what had it.
              e.currentTarget.focus({ preventScroll: true })
              setOpen(true)
            }}
          >
            {tp.edit}
          </Button>
        </div>
      </SettingsRow>
      <BlockError id={partId('online.fields')} />
      <Paths key={String(open)} open={open} onOpenChange={setOpen} c={c} />
    </BlockPart>
  )
}

function Paths({ open, onOpenChange, c }: { open: boolean; onOpenChange: (open: boolean) => void; c: Control }) {
  const id = useId()
  // What the page holds when the dialog opens; closed without applying, it is forgotten.
  const [typed, setTyped] = useState(c.v.fields)
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={tp.fields}
      description={tp.fieldsHelp}
      cancel={tp.cancel}
      submit={tp.apply}
      busy={false}
      error=""
      slot="ip-field-paths"
      onSubmit={() => {
        const fields = Object.fromEntries(
          Object.entries(typed)
            .filter(([, v]) => v === '' || v.trim())
            .map(([k, v]) => [k, v.trim()]),
        )
        c.set({ fields })
        onOpenChange(false)
      }}
    >
      {GROUPS.map((g) => (
        <fieldset key={g.id} className="grid min-w-0 gap-2 not-first:mt-2">
          <legend className="mb-2 text-sm font-semibold">{tp.fieldGroups[g.id]}</legend>
          <div className="grid min-w-0 grid-cols-1 items-start gap-3 sm:grid-cols-2">
            {g.fields.map((f) => (
              <div key={f} className="grid min-w-0 gap-1">
                <Label htmlFor={`${id}-${f}`}>{nameOf(f)}</Label>
                <Input
                  id={`${id}-${f}`}
                  name={f}
                  className="min-h-9 font-mono"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  maxLength={200}
                  placeholder={typed[f] === '' ? tp.fieldOff : undefined}
                  value={typed[f] ?? ''}
                  onChange={(e) => {
                    // Emptied by hand, the field is found automatically again.
                    const next = { ...typed, [f]: e.target.value }
                    if (!e.target.value) delete next[f]
                    setTyped(next)
                  }}
                />
              </div>
            ))}
          </div>
        </fieldset>
      ))}
    </FormDialog>
  )
}
