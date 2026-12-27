import { useId } from 'react'
import { Label } from '@/components/ui/label'
import { Reveal } from '@/components/ui/motion'
import { NativeSelect } from '@/components/ui/native-select'
import { tip } from '@/i18n/ipPlaces'
import { SecretField } from './SecretField'
import { TextField } from './TextField'
import type { Control } from './control'
import type { SecretSent } from './model'

const tp = tip.panel
const SENT: SecretSent[] = ['none', 'header', 'address']

export function CreditField({ c, which }: { c: Control; which: 'database' | 'online' }) {
  return (
    <TextField
      c={c}
      field={`${which}.credit`}
      name={`${which}Credit`}
      label={tp.credit}
      help={tp.creditHelp}
      maxLength={200}
      value={which === 'database' ? c.v.dbCredit : c.v.credit}
      onText={(t) => c.set(which === 'database' ? { dbCredit: t } : { credit: t })}
    />
  )
}

// An address of the site's own, how its secret is sent, and the secret.
export function CustomAddress({ c, which }: { c: Control; which: 'database' | 'online' }) {
  const id = useId()
  const db = which === 'database'
  const sent = db ? c.v.dbSent : c.v.sent
  const stored = c.state.secrets[db ? 'database' : 'custom']
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4" data-slot="custom-address">
      <TextField
        c={c}
        field={`${which}.address`}
        name={`${which}Address`}
        label={db ? tp.downloadAddress : tp.address}
        help={[db ? tp.downloadHelp : tp.addressHelp, ...(sent === 'address' ? [tp.keyHelp] : [])]}
        type="url"
        inputMode="url"
        autoCapitalize="off"
        maxLength={2000}
        value={db ? c.v.dbAddress : c.v.address}
        onText={(t) => c.set(db ? { dbAddress: t } : { address: t })}
      />
      <div className="grid min-w-0 gap-1.5">
        <Label htmlFor={`${id}-sent`}>{tp.sent}</Label>
        <NativeSelect
          id={`${id}-sent`}
          name={`${which}Sent`}
          className="min-h-9"
          disabled={c.disabled}
          value={sent}
          onChange={(e) => {
            const s = e.target.value as SecretSent
            c.set(db ? { dbSent: s } : { sent: s })
          }}
        >
          {SENT.map((s) => (
            <option key={s} value={s}>
              {tp.sentChoices[s]}
            </option>
          ))}
        </NativeSelect>
      </div>
      <Reveal open={sent === 'header'}>
        {sent === 'header' && (
          <TextField
            c={c}
            field={`${which}.header`}
            name={`${which}Header`}
            label={tp.headerName}
            help={tp.headerHelp}
            autoCapitalize="off"
            maxLength={200}
            value={db ? c.v.dbHeader : c.v.header}
            onText={(t) => c.set(db ? { dbHeader: t } : { header: t })}
          />
        )}
      </Reveal>
      <Reveal open={sent !== 'none'}>
        {sent !== 'none' && <SecretField c={c} name={db ? 'database' : 'custom'} label={tp.key} />}
      </Reveal>
      <Reveal open={sent === 'none' && stored}>
        {sent === 'none' && stored && <p className="text-xs text-muted-foreground">{tp.secretDropped}</p>}
      </Reveal>
      <CreditField c={c} which={which} />
    </div>
  )
}
