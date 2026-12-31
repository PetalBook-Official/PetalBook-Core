import { useEffect, useId, useRef, type ReactNode } from 'react'
import { CircleAlert, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { useUpdateIpPlaces } from '@/api/admin'
import { FormNotice } from '@/components/auth/Field'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Reveal } from '@/components/ui/motion'
import { NativeSelect } from '@/components/ui/native-select'
import { SwitchField } from '@/components/ui/switch-field'
import { formatBytes } from '@/lib/bytes'
import { CARD_EDGE } from '@/lib/density'
import { absoluteTime } from '@/lib/time'
import { t } from '@/i18n'
import { tip } from '@/i18n/ipPlaces'
import { PlaceSource } from '../AddressPlace'
import { BlockError, BlockPart, Changed } from '../settings/Changed'
import { CreditField, CustomAddress } from './CustomAddress'
import { SecretField } from './SecretField'
import { TextField } from './TextField'
import { partId, type Control } from './control'
import type { Values } from './model'

const tp = tip.panel
const SOURCES = ['dbip-city', 'dbip-country', 'maxmind-city', 'ipinfo-lite', 'url', 'own', 'off'] as const

export function AccountFields({ c }: { c: Control }) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <TextField
        c={c}
        field="maxmindAccount"
        name="maxmindAccount"
        label={tp.account}
        inputMode="numeric"
        value={c.v.account}
        onText={(account) => c.set({ account })}
      />
      <SecretField c={c} name="maxmind" label={tp.licenseKey} />
    </div>
  )
}

const when = (on: boolean, content: () => ReactNode) => <Reveal open={on}>{on && content()}</Reveal>

export function DatabaseSource({ c }: { c: Control }) {
  const id = useId()
  const source = c.v.source
  // The update fetches what is saved: a change of the database that is not saved yet would be missed.
  const unsaved =
    ['database.source', 'database.address', 'database.header'].some(c.changed) ||
    (source === 'maxmind-city' && (c.changed('maxmindAccount') || c.changed('secrets.maxmind'))) ||
    (source === 'ipinfo-lite' && c.changed('secrets.ipinfo')) ||
    (source === 'url' && c.changed('secrets.database'))
  return (
    <SettingsSection title={tp.database} description={tp.databaseIntro}>
      <div className="grid min-w-0 grid-cols-1 gap-4">
        <BlockPart id={partId('database.source')}>
          <Changed on={c.changed('database.source')}>
            <div className="grid gap-1.5 min-w-0">
              <Label htmlFor={`${id}-source`}>{tp.source}</Label>
              <NativeSelect
                id={`${id}-source`}
                name="databaseSource"
                className="min-h-9"
                disabled={c.disabled}
                value={source}
                onChange={(e) => c.set({ source: e.target.value as Values['source'] })}
              >
                {SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {tp.sources[s]}
                  </option>
                ))}
              </NativeSelect>
              <p className="text-xs break-words text-muted-foreground" data-slot="source-help">
                {tp.sourceHelp[source]}
              </p>
            </div>
          </Changed>
          <BlockError id={partId('database.source')} />
        </BlockPart>
        {when(source === 'maxmind-city', () => (
          <AccountFields c={c} />
        ))}
        {when(source === 'ipinfo-lite', () => (
          <SecretField c={c} name="ipinfo" label={tp.token} />
        ))}
        {when(source === 'url', () => (
          <CustomAddress c={c} which="database" />
        ))}
        {when(source === 'own', () => (
          <div className="grid min-w-0 grid-cols-1 gap-4">
            <p className="text-sm break-words text-muted-foreground">{tp.ownPath}</p>
            <CreditField c={c} which="database" />
          </div>
        ))}
        {when(source !== 'off', () => (
          <BlockPart id={partId('database.automatic')}>
            <Changed on={c.changed('database.automatic')}>
              <SwitchField
                id={`${id}-auto`}
                label={tp.automatic}
                help={tp.automaticHelp}
                checked={c.v.automatic}
                disabled={c.disabled}
                onCheckedChange={(automatic) => c.set({ automatic })}
              />
            </Changed>
            <BlockError id={partId('database.automatic')} />
          </BlockPart>
        ))}
        {when(source !== 'off' && c.state.settings.mail !== undefined, () => (
          <BlockPart id={partId('mail')}>
            <Changed on={c.changed('mail')}>
              <SwitchField
                id={`${id}-mail`}
                label={tp.mail}
                help={tp.mailHelp}
                checked={!!c.v.mail}
                disabled={c.disabled}
                onCheckedChange={(mail) => c.set({ mail })}
              />
            </Changed>
            <BlockError id={partId('mail')} />
          </BlockPart>
        ))}
        <Current c={c} unsaved={unsaved} />
      </div>
    </SettingsSection>
  )
}

// The database in use, how it goes with updating it, and "Update now".
function Current({ c, unsaved }: { c: Control; unsaved: boolean }) {
  const state = c.state
  const update = useUpdateIpPlaces()
  const asked = useRef(false)
  const busy = update.isPending || state.running
  const error = state.lastTry?.error ?? null
  // What was asked for is done: said once. A failure stays in the box.
  useEffect(() => {
    if (!asked.current || busy) return
    asked.current = false
    if (!error && !update.error) toast.success(tp.updated)
  }, [busy, error, update.error])
  const db = state.database
  const why = unsaved ? tp.saveFirst : state.settings.database.source === 'off' ? tp.offDisabled : ''
  const next = state.running
    ? tp.updating
    : state.nextTry
      ? tp.nextUpdate(absoluteTime(state.nextTry))
      : state.automatic === 'local'
        ? tp.local
        : ''
  return (
    <div className={`min-w-0 rounded-md border p-3 ${CARD_EDGE}`} data-slot="places-database">
      <p className="text-xs text-muted-foreground">{tp.stateTitle}</p>
      {db ? (
        <>
          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-2">
            <span className="min-w-0 text-sm font-medium break-words">{tp.sources[db.source]}</span>
            <Badge variant="secondary">{db.granularity === 'city' ? tp.city : tp.country}</Badge>
          </div>
          <p className="mt-1 text-xs break-words text-muted-foreground">
            {tp.built(absoluteTime(db.built))} · {tp.fetched(absoluteTime(db.fetched))} · {formatBytes(db.bytes)}
          </p>
        </>
      ) : (
        <p className="mt-1 text-sm break-words text-muted-foreground">{tp.none}</p>
      )}
      {next && <p className="mt-1 text-xs break-words text-muted-foreground">{next}</p>}
      <Reveal open={!!error && !state.running}>
        {error && state.lastTry && (
          <p className="mt-2 flex items-start gap-1.5 text-sm text-destructive" role="alert" data-slot="places-error">
            <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 break-words">
              {t.fmt.labeled(tp.lastFailed(absoluteTime(state.lastTry.at)), tp.errors[error])}
            </span>
          </p>
        )}
      </Reveal>
      <PlaceSource source={db?.source} credit={db?.credit} className="mt-2" />
      <div className="mt-3">
        <Button
          type="button"
          variant="outline"
          className="touch-hit-y"
          disabled={!!why}
          aria-describedby={why ? 'places-update-why' : undefined}
          busy={busy && tp.updating}
          onClick={() => {
            asked.current = true
            update.mutate()
          }}
        >
          <RefreshCw aria-hidden="true" />
          {tp.update}
        </Button>
      </div>
      <Reveal open={!!why}>
        {why && (
          <p id="places-update-why" className="mt-1 text-xs text-muted-foreground">
            {why}
          </p>
        )}
      </Reveal>
      <FormNotice>{update.error?.message}</FormNotice>
    </div>
  )
}
