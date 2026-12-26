import { useEffect, useId, useRef } from 'react'
import { CircleAlert, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'
import {
  ipPlacesKey,
  useChangeSecret,
  useIpPlaces,
  usePutSetting,
  useSecrets,
  useSiteSettings,
  useUpdateIpPlaces,
} from '@/api/admin'
import type { IpPlacesState, PlaceSource as Source } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { SectionSkeleton } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Reveal, Swap } from '@/components/ui/motion'
import { NativeSelect } from '@/components/ui/native-select'
import { Switch } from '@/components/ui/switch'
import { formatBytes } from '@/lib/bytes'
import { CARD_EDGE, SECTION_STACK } from '@/lib/density'
import { absoluteTime } from '@/lib/time'
import { t } from '@/i18n'
import { tip } from '@/i18n/ipPlaces'
import { PlaceSource } from './AddressPlace'
import { BlockError, BlockPart, Changed } from './settings/Changed'
import { SettingsDraft, settingError, useDraftBlock, useFormValues, useSettingsDraft } from './settings/draft'

const tp = tip.panel
const SOURCES = ['dbip-city', 'dbip-country', 'maxmind-city', 'ipinfo-lite', 'own', 'off'] as const
type Choice = Source | 'off'

const LICENSE = 'maxmind.licenseKey'
const TOKEN = 'ipinfo.token'

// The places of addresses (docs/api.md, "Places of addresses"), a tab of the audit log for the site: the database, and
// the details online. Saved with the page's bar; "Update now" is an action of its own.
export function IpPlacesPanel() {
  const state = useIpPlaces()
  const settings = useSiteSettings()
  const secrets = useSecrets()
  if (state.isPending || settings.isPending || secrets.isPending) return <SectionSkeleton />
  const failed = [state, settings, secrets].find((q) => q.isError)
  if (failed)
    return (
      <ErrorState
        error={failed.error}
        message={t.fmt.labeled(tp.loadFailed, failed.error?.message ?? '')}
        onRetry={() => void Promise.all([state.refetch(), settings.refetch(), secrets.refetch()])}
      />
    )
  const value = (key: string) => settings.data!.settings.find((s) => s.key === key)?.site.value
  const isSet = (name: string) => !!secrets.data!.find((s) => s.name === name)?.set
  return (
    <SettingsDraft className={`grid w-full max-w-3xl min-w-0 grid-cols-1 ${SECTION_STACK}`} slot="ip-places">
      <Form
        state={state.data!}
        saved={{
          source: (value('audit.places.source') as Choice | undefined) ?? 'dbip-city',
          automatic: value('audit.places.update') !== false,
          account: String(value('audit.places.maxmindAccount') ?? ''),
          online: value('audit.places.online') === true,
        }}
        hasLicense={isSet(LICENSE)}
        hasToken={isSet(TOKEN)}
      />
    </SettingsDraft>
  )
}

type Mode = 'keep' | 'replace' | 'clear'
interface Values {
  source: Choice
  automatic: boolean
  account: string
  online: boolean
  license: string
  licenseMode: Mode
  token: string
  tokenMode: Mode
}
type Part = 'source' | 'automatic' | 'account' | 'online' | 'license' | 'token'
const idOf = (p: Part) => `ipPlaces:${p}`

function Form({
  state,
  saved,
  hasLicense,
  hasToken,
}: {
  state: IpPlacesState
  saved: Pick<Values, 'source' | 'automatic' | 'account' | 'online'>
  hasLicense: boolean
  hasToken: boolean
}) {
  const id = useId()
  const qc = useQueryClient()
  const put = usePutSetting()
  const secret = useChangeSecret()
  const store = useSettingsDraft()?.store
  const form = useFormValues<Values>({
    ...saved,
    license: '',
    licenseMode: 'keep',
    token: '',
    tokenMode: 'keep',
  })
  const v = form.values

  const secretChanged = (typed: string, mode: Mode) => typed !== '' || mode === 'clear'
  // Only what the form shows is saved and checked: what was typed for a source that is not chosen any more stays unsent.
  const shown = (p: Part) =>
    p === 'account' || p === 'license' ? v.source === 'maxmind-city' : p !== 'automatic' || v.source !== 'off'
  const all: Part[] = [
    ...(secretChanged(v.license, v.licenseMode) ? (['license'] as const) : []),
    ...(secretChanged(v.token, v.tokenMode) ? (['token'] as const) : []),
    ...(['account', 'source', 'automatic', 'online'] as const).filter((k) => form.changed.includes(k)),
  ]
  const parts = all.filter(shown)

  const { saving } = useDraftBlock(
    parts.map(idOf),
    () => {
      // Secrets first, so that a new source never starts without its key.
      const names: Record<Part, string> = {
        license: tp.licenseKey,
        token: tp.token,
        account: tp.account,
        source: tp.source,
        automatic: tp.automatic,
        online: tp.onlineSwitch,
      }
      const writeSecret = (name: string, typed: string, mode: Mode) =>
        secret.mutateAsync({ name, value: mode === 'clear' ? null : typed })
      const writeSetting = (key: string, value: unknown) => put.mutateAsync({ key, value })
      const run: Record<Part, () => Promise<unknown>> = {
        license: () => writeSecret(LICENSE, v.license, v.licenseMode),
        token: () => writeSecret(TOKEN, v.token, v.tokenMode),
        account: () => writeSetting('audit.places.maxmindAccount', v.account.trim()),
        source: () => writeSetting('audit.places.source', v.source),
        automatic: () => writeSetting('audit.places.update', v.automatic),
        online: () => writeSetting('audit.places.online', v.online),
      }
      const fields: Record<Part, (keyof Values)[]> = {
        license: ['license', 'licenseMode'],
        token: ['token', 'tokenMode'],
        account: ['account'],
        source: ['source'],
        automatic: ['automatic'],
        online: ['online'],
      }
      const steps = [...parts]
      const refused = (p: Part, why: string) => {
        store?.setMessage(idOf(p), { tone: 'error', text: tp.saveFailed(names[p], why) })
        return false
      }
      return async () => {
        for (const p of steps) store?.setMessage(idOf(p), null)
        if (steps.includes('account') && !/^\d{0,20}$/.test(v.account.trim()))
          return refused('account', tp.accountInvalid)
        try {
          for (const p of steps) {
            try {
              await run[p]()
            } catch (e) {
              return refused(p, settingError(e) || tp.saveFailedOther)
            }
            form.drop(fields[p])
          }
          return true
        } finally {
          // The state says what the server does with it now.
          void qc.invalidateQueries({ queryKey: ipPlacesKey })
        }
      }
    },
    form.reset,
  )

  const changed = (p: Part) => parts.includes(p)
  const secretField = (p: 'license' | 'token', label: string, help?: string) => (
    <BlockPart id={idOf(p)}>
      <Changed on={changed(p)}>
        <SecretField
          name={p === 'token' ? 'token' : 'licenseKey'}
          label={label}
          help={help}
          isSet={p === 'token' ? hasToken : hasLicense}
          value={v[p]}
          mode={v[`${p}Mode`]}
          disabled={saving}
          onChange={(value, mode) => form.set({ [p]: value, [`${p}Mode`]: mode })}
        />
      </Changed>
      <BlockError id={idOf(p)} />
    </BlockPart>
  )

  return (
    <>
      <SettingsSection title={tp.database} description={tp.databaseIntro}>
        <div className="grid min-w-0 gap-4">
          <BlockPart id={idOf('source')}>
            <Changed on={changed('source')} className="grid gap-1.5">
              <Label htmlFor={`${id}-source`}>{tp.source}</Label>
              <NativeSelect
                id={`${id}-source`}
                className="min-h-9"
                disabled={saving}
                value={v.source}
                onChange={(e) => form.set({ source: e.target.value as Choice })}
              >
                {SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {tp.sources[s]}
                  </option>
                ))}
              </NativeSelect>
              <p className="text-xs text-muted-foreground" data-slot="source-help">
                {tp.sourceHelp[v.source]}
              </p>
            </Changed>
            <BlockError id={idOf('source')} />
          </BlockPart>
          <Reveal open={v.source === 'maxmind-city'}>
            {v.source === 'maxmind-city' && (
              <div className="grid gap-4">
                <BlockPart id={idOf('account')}>
                  <Changed on={changed('account')} className="grid gap-1.5">
                    <Label htmlFor={`${id}-account`}>{tp.account}</Label>
                    <Input
                      id={`${id}-account`}
                      name="maxmindAccount"
                      className="min-h-9"
                      inputMode="numeric"
                      autoComplete="off"
                      spellCheck={false}
                      disabled={saving}
                      value={v.account}
                      onChange={(e) => form.set({ account: e.target.value })}
                    />
                  </Changed>
                  <BlockError id={idOf('account')} />
                </BlockPart>
                {secretField('license', tp.licenseKey)}
              </div>
            )}
          </Reveal>
          <Reveal open={v.source === 'ipinfo-lite'}>
            {v.source === 'ipinfo-lite' && secretField('token', tp.token)}
          </Reveal>
          <Reveal open={v.source === 'own'}>
            {v.source === 'own' && <p className="text-sm break-words text-muted-foreground">{tp.ownPath}</p>}
          </Reveal>
          <Reveal open={v.source !== 'off'}>
            {v.source !== 'off' && (
              <BlockPart id={idOf('automatic')}>
                <Changed on={changed('automatic')}>
                  <SwitchRow
                    id={`${id}-auto`}
                    label={tp.automatic}
                    help={tp.automaticHelp}
                    checked={v.automatic}
                    disabled={saving}
                    onChange={(automatic) => form.set({ automatic })}
                  />
                </Changed>
                <BlockError id={idOf('automatic')} />
              </BlockPart>
            )}
          </Reveal>
          <Database state={state} saved={saved.source} drafted={v.source} />
        </div>
      </SettingsSection>
      <SettingsSection title={tp.online}>
        <div className="grid min-w-0 gap-4">
          <BlockPart id={idOf('online')}>
            <Changed on={changed('online')}>
              <SwitchRow
                id={`${id}-online`}
                label={tp.onlineSwitch}
                help={tp.onlineHelp}
                checked={v.online}
                disabled={saving}
                onChange={(online) => form.set({ online })}
              />
            </Changed>
            <BlockError id={idOf('online')} />
          </BlockPart>
          <Swap on={v.source === 'ipinfo-lite' ? 'shared' : 'own'}>
            {v.source === 'ipinfo-lite' ? (
              <p className="text-xs text-muted-foreground">{tp.tokenShared}</p>
            ) : (
              secretField('token', tp.token, hasToken ? '' : tp.tokenOptional)
            )}
          </Swap>
        </div>
      </SettingsSection>
    </>
  )
}

function SwitchRow({
  id,
  label,
  help,
  checked,
  disabled,
  onChange,
}: {
  id: string
  label: string
  help: string
  checked: boolean
  disabled: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      <Switch
        id={id}
        className="mt-0.5 min-h-6 min-w-11"
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
      <div className="grid min-w-0 flex-1 grid-cols-1 gap-0.5 break-words">
        <Label htmlFor={id} className="leading-6">
          {label}
        </Label>
        <p className="text-xs text-muted-foreground">{help}</p>
      </div>
    </div>
  )
}

// A secret is written and never shown: one that is set says so, with replacing and clearing it; a new one is typed into
// a field that starts empty.
function SecretField({
  name,
  label,
  help,
  isSet,
  value,
  mode,
  disabled,
  onChange,
}: {
  name: string
  label: string
  help?: string
  isSet: boolean
  value: string
  mode: Mode
  disabled: boolean
  onChange: (value: string, mode: Mode) => void
}) {
  const id = useId()
  const typing = !isSet || mode === 'replace'
  return (
    <div className="grid min-w-0 gap-1.5" data-slot="secret-field" data-name={name}>
      <Swap on={typing ? 'typing' : mode}>
        {typing ? (
          <div className="grid gap-1.5">
            <Label htmlFor={id}>{label}</Label>
            <Input
              id={id}
              name={name}
              type="password"
              className="min-h-9"
              autoComplete="new-password"
              autoCapitalize="off"
              spellCheck={false}
              data-secret=""
              disabled={disabled}
              value={value}
              onChange={(e) => onChange(e.target.value, mode === 'clear' ? 'keep' : mode)}
            />
            {isSet && (
              <div>
                <Button
                  type="button"
                  variant="ghost"
                  className="touch-hit-y"
                  aria-label={tp.keepFor(label)}
                  onClick={() => onChange('', 'keep')}
                >
                  {tp.keep}
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="text-sm font-medium">{label}</span>
            <Badge variant={mode === 'clear' ? 'outline' : 'secondary'}>
              {mode === 'clear' ? tp.willClear : tp.set}
            </Badge>
            {mode === 'clear' ? (
              <Button
                type="button"
                variant="ghost"
                className="touch-hit-y"
                aria-label={tp.keepFor(label)}
                disabled={disabled}
                onClick={() => onChange('', 'keep')}
              >
                {tp.keep}
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  className="touch-hit-y"
                  aria-label={tp.replaceFor(label)}
                  disabled={disabled}
                  onClick={() => onChange('', 'replace')}
                >
                  {tp.replace}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="touch-hit-y"
                  aria-label={tp.clearFor(label)}
                  disabled={disabled}
                  onClick={() => onChange('', 'clear')}
                >
                  {tp.clear}
                </Button>
              </>
            )}
          </div>
        )}
      </Swap>
      {help !== undefined && (
        <Reveal open={!!help}>{help && <p className="text-xs text-muted-foreground">{help}</p>}</Reveal>
      )}
    </div>
  )
}

// The database in use, how it goes with updating it, and "Update now".
function Database({ state, saved, drafted }: { state: IpPlacesState; saved: Choice; drafted: Choice }) {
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
  const why = drafted !== saved ? tp.saveFirst : saved === 'off' ? tp.offDisabled : ''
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
      <PlaceSource source={db?.source} className="mt-2" />
      <div className="mt-2">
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
