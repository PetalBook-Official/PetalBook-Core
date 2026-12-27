import { useId } from 'react'
import { ExternalLink } from 'lucide-react'
import type { OnlineProvider } from '@/api/types'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { Label } from '@/components/ui/label'
import { Swap } from '@/components/ui/motion'
import { NativeSelect } from '@/components/ui/native-select'
import { SwitchField } from '@/components/ui/switch-field'
import { tip } from '@/i18n/ipPlaces'
import { BlockError, BlockPart, Changed } from '../settings/Changed'
import { CustomAddress } from './CustomAddress'
import { AccountFields } from './DatabaseSource'
import { FieldPaths } from './FieldPaths'
import { SecretField } from './SecretField'
import { SourceTest } from './SourceTest'
import { partId, type Control } from './control'
import { isMaxMind } from './model'

const tp = tip.panel
const GROUPS: { id: 'free' | 'paid' | 'custom'; providers: OnlineProvider[] }[] = [
  { id: 'free', providers: ['ipinfo', 'geolite', 'ip2location', 'ipregistry', 'ipgeolocation', 'ipdata'] },
  { id: 'paid', providers: ['geoip-city', 'geoip-insights'] },
  { id: 'custom', providers: ['custom'] },
]
// Where a key of each is got.
const KEYS: Record<Exclude<OnlineProvider, 'custom'>, string> = {
  ipinfo: 'https://ipinfo.io/signup',
  geolite: 'https://www.maxmind.com/en/geolite2/signup',
  'geoip-city': 'https://www.maxmind.com/en/geoip-api-web-services',
  'geoip-insights': 'https://www.maxmind.com/en/geoip-api-web-services',
  ip2location: 'https://www.ip2location.io/pricing',
  ipregistry: 'https://ipregistry.co/pricing',
  ipgeolocation: 'https://ipgeolocation.io/pricing.html',
  ipdata: 'https://ipdata.co/pricing.html',
}

function sourceName(c: Control): string {
  if (c.v.provider !== 'custom') return tp.providers[c.v.provider]
  const address = c.v.address.trim()
  return (URL.canParse(address) && new URL(address).host) || tp.theSource
}

// What the chosen source needs, and nothing else.
function Needs({ c }: { c: Control }) {
  const p = c.v.provider
  const shared = (text: string) => <p className="text-xs break-words text-muted-foreground">{text}</p>
  if (p === 'custom')
    return (
      <div className="grid min-w-0 grid-cols-1 gap-4">
        <CustomAddress c={c} which="online" />
        <FieldPaths c={c} />
      </div>
    )
  if (isMaxMind(p)) return c.v.source === 'maxmind-city' ? shared(tp.maxmindShared) : <AccountFields c={c} />
  if (p === 'ipinfo')
    return c.v.source === 'ipinfo-lite' ? shared(tp.tokenShared) : <SecretField c={c} name="ipinfo" label={tp.token} />
  return <SecretField key={p} c={c} name={p as 'ipdata'} label={tp.keyOf(tp.providers[p])} />
}

export function OnlineSource({ c }: { c: Control }) {
  const id = useId()
  const p = c.v.provider
  return (
    <SettingsSection title={tp.online}>
      <div className="grid min-w-0 grid-cols-1 gap-4">
        <BlockPart id={partId('online.on')}>
          <Changed on={c.changed('online.on')}>
            <SwitchField
              id={`${id}-online`}
              label={tp.onlineSwitch}
              help={tp.onlineHelp(sourceName(c))}
              checked={c.v.on}
              disabled={c.disabled}
              onCheckedChange={(on) => c.set({ on })}
            />
          </Changed>
          <BlockError id={partId('online.on')} />
        </BlockPart>
        <BlockPart id={partId('online.provider')}>
          <Changed on={c.changed('online.provider')}>
            <div className="grid gap-1.5 min-w-0">
              <Label htmlFor={`${id}-provider`}>{tp.onlineSource}</Label>
              <NativeSelect
                id={`${id}-provider`}
                name="provider"
                className="min-h-9"
                disabled={c.disabled}
                value={p}
                onChange={(e) => c.set({ provider: e.target.value as OnlineProvider })}
              >
                {GROUPS.map((g) => (
                  <optgroup key={g.id} label={tp.groups[g.id]}>
                    {g.providers.map((x) => (
                      <option key={x} value={x}>
                        {tp.providers[x]}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </NativeSelect>
              <p className="text-xs break-words text-muted-foreground" data-slot="provider-help">
                {tp.providerHelp[p]}
              </p>
              {p !== 'custom' && (
                <a
                  href={KEYS[p]}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="touch-hit-y inline-flex min-h-8 items-center gap-1 justify-self-start rounded-sm text-sm underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  {tp.getKey}
                  <ExternalLink aria-hidden="true" className="size-3.5" />
                </a>
              )}
            </div>
          </Changed>
          <BlockError id={partId('online.provider')} />
        </BlockPart>
        <Swap on={p}>
          <Needs c={c} />
        </Swap>
        <SourceTest c={c} />
      </div>
    </SettingsSection>
  )
}
