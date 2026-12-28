// What the page of the IP places holds, and what of it is sent (docs/api.md, "Places of addresses"). What belongs to a
// source that is not chosen stays in the draft and is not sent: the saved values are, so a half-written address never
// stops the change to another source.

import type {
  IpFieldName,
  IpPlacesInput,
  IpPlacesSettings,
  IpPlacesState,
  IpSecretName,
  OnlineProvider,
  PlaceSource,
} from '@/api/types'
import { tip } from '@/i18n/ipPlaces'

export type SecretSent = 'none' | 'header' | 'address'
export type SecretMode = 'keep' | 'replace' | 'clear'
export interface SecretDraft {
  typed: string
  mode: SecretMode
}
export interface Values {
  source: PlaceSource | 'off'
  automatic: boolean
  mail: boolean | undefined
  dbAddress: string
  dbHeader: string
  dbSent: SecretSent
  dbCredit: string
  on: boolean
  provider: OnlineProvider
  address: string
  header: string
  sent: SecretSent
  credit: string
  fields: Partial<Record<IpFieldName, string>>
  account: string
  secrets: Partial<Record<IpSecretName, SecretDraft>>
}

export const sentOf = (address: string, header: string): SecretSent =>
  header ? 'header' : address.includes('{key}') ? 'address' : 'none'

export function initialValues(s: IpPlacesSettings): Values {
  return {
    source: s.database.source,
    automatic: s.database.automatic,
    mail: s.mail,
    dbAddress: s.database.address,
    dbHeader: s.database.header,
    dbSent: sentOf(s.database.address, s.database.header),
    dbCredit: s.database.credit,
    on: s.online.on,
    provider: s.online.provider,
    address: s.online.address,
    header: s.online.header,
    sent: sentOf(s.online.address, s.online.header),
    credit: s.online.credit,
    fields: s.online.fields,
    account: s.maxmindAccount,
    secrets: {},
  }
}

export const isMaxMind = (p: OnlineProvider) => p === 'geolite' || p === 'geoip-city' || p === 'geoip-insights'

function databaseSecret(v: Values): IpSecretName | null {
  if (v.source === 'maxmind-city') return 'maxmind'
  if (v.source === 'ipinfo-lite') return 'ipinfo'
  return v.source === 'url' && v.dbSent !== 'none' ? 'database' : null
}

function onlineSecret(v: Values): IpSecretName | null {
  if (isMaxMind(v.provider)) return 'maxmind'
  if (v.provider === 'custom') return v.sent === 'none' ? null : 'custom'
  return v.provider as IpSecretName
}

const usesAccount = (v: Values) => v.source === 'maxmind-city' || isMaxMind(v.provider)

export function wireSettings(v: Values, saved: IpPlacesSettings): IpPlacesSettings {
  const url = v.source === 'url'
  const custom = v.provider === 'custom'
  return {
    database: {
      source: v.source,
      automatic: v.automatic,
      address: url ? v.dbAddress.trim() : saved.database.address,
      header: url ? (v.dbSent === 'header' ? v.dbHeader.trim() : '') : saved.database.header,
      credit: url || v.source === 'own' ? v.dbCredit.trim() : saved.database.credit,
    },
    online: {
      on: v.on,
      provider: v.provider,
      address: custom ? v.address.trim() : saved.online.address,
      header: custom ? (v.sent === 'header' ? v.header.trim() : '') : saved.online.header,
      credit: custom ? v.credit.trim() : saved.online.credit,
      fields: custom ? v.fields : saved.online.fields,
    },
    maxmindAccount: usesAccount(v) ? v.account.trim() : saved.maxmindAccount,
    mail: v.mail,
  }
}

function secretsOf(v: Values, names: (IpSecretName | null)[]) {
  const out: NonNullable<IpPlacesInput['secrets']> = {}
  for (const name of names) {
    const d = name && v.secrets[name]
    if (!name || !d) continue
    if (d.mode === 'clear') out[name] = null
    else if (d.typed !== '') out[name] = d.typed
  }
  return out
}

// A stored secret of an address of one's own that says it needs none any more goes: the server takes none without a
// place for it.
function dropped(v: Values, stored: IpPlacesState['secrets'], which: 'database' | 'online') {
  const out: NonNullable<IpPlacesInput['secrets']> = {}
  if (which === 'database' && v.source === 'url' && v.dbSent === 'none' && stored.database) out.database = null
  if (which === 'online' && v.provider === 'custom' && v.sent === 'none' && stored.custom) out.custom = null
  return out
}

export function saveInput(v: Values, state: IpPlacesState): Required<IpPlacesInput> {
  return {
    settings: wireSettings(v, state.settings),
    secrets: {
      ...secretsOf(v, [databaseSecret(v), onlineSecret(v)]),
      ...dropped(v, state.secrets, 'database'),
      ...dropped(v, state.secrets, 'online'),
    },
  }
}

// The test uses the online source only: the database goes as it is saved.
export function testInput(v: Values, state: IpPlacesState): Required<IpPlacesInput> {
  const settings = wireSettings(v, state.settings)
  return {
    settings: {
      ...settings,
      database: state.settings.database,
      mail: state.settings.mail,
      maxmindAccount: isMaxMind(v.provider) ? v.account.trim() : state.settings.maxmindAccount,
    },
    secrets: { ...secretsOf(v, [onlineSecret(v)]), ...dropped(v, state.secrets, 'online') },
  }
}

// What differs from the server, under the names the server gives the fields in a refusal.
export function changedFields(input: Required<IpPlacesInput>, saved: IpPlacesSettings): string[] {
  const out: string[] = []
  for (const part of ['database', 'online'] as const) {
    const a = input.settings[part] as unknown as Record<string, unknown>
    const b = saved[part] as unknown as Record<string, unknown>
    for (const k of Object.keys(a)) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) out.push(`${part}.${k}`)
  }
  if (input.settings.maxmindAccount !== saved.maxmindAccount) out.push('maxmindAccount')
  if (input.settings.mail !== saved.mail) out.push('mail')
  for (const name of Object.keys(input.secrets)) out.push(`secrets.${name}`)
  return out
}

// The stored secret was given for another address or header than the one now typed.
export function givenAgain(v: Values, state: IpPlacesState, name: IpSecretName): boolean {
  if (name !== 'database' && name !== 'custom') return false
  if (!state.secrets[name]) return false
  const part = name === 'database' ? 'database' : 'online'
  const now = wireSettings(v, state.settings)[part]
  const was = state.settings[part]
  return now.address !== was.address || now.header !== was.header
}

export interface Problem {
  field: string
  text: string
}

// What is refused in place, before anything is sent.
export function problemOf(v: Values, state: IpPlacesState, scope: 'save' | 'test'): Problem | null {
  const tp = tip.panel
  const accountUsed = scope === 'save' ? usesAccount(v) : isMaxMind(v.provider)
  if (accountUsed && !/^\d{0,20}$/.test(v.account.trim())) return { field: 'maxmindAccount', text: tp.accountInvalid }
  const own = [
    scope === 'save' && v.source === 'url'
      ? { part: 'database', secret: 'database' as const, address: v.dbAddress, header: v.dbHeader, sent: v.dbSent }
      : null,
    v.provider === 'custom'
      ? { part: 'online', secret: 'custom' as const, address: v.address, header: v.header, sent: v.sent }
      : null,
  ]
  const input = saveInput(v, state)
  for (const o of own) {
    if (!o) continue
    const address = o.address.trim()
    if (!address) return { field: `${o.part}.address`, text: tp.addressNeeded }
    if (o.sent === 'header' && !o.header.trim()) return { field: `${o.part}.header`, text: tp.headerNeeded }
    if (o.sent === 'address' && !address.includes('{key}'))
      return { field: `${o.part}.address`, text: tp.keyPlaceNeeded }
    if (o.sent !== 'address' && address.includes('{key}'))
      return { field: `${o.part}.address`, text: tp.keyPlaceUnused }
    if (o.sent !== 'none' && givenAgain(v, state, o.secret) && input.secrets[o.secret] === undefined)
      return { field: `secrets.${o.secret}`, text: tp.secretAgain }
  }
  return null
}
