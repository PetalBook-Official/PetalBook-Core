// The places of addresses (docs/api.md, "Places of addresses"): a table from example addresses to places, the settings
// with their refusals, the database the server holds and how its update goes, and what each online source says of an
// address. It looks nothing up.

import type {
  AuditPlace,
  IpDetails,
  IpPlacesDatabase,
  IpPlacesError,
  IpPlacesInput,
  IpPlacesSettings,
  IpPlacesTest,
  IpSecretName,
  OnlineProvider,
  PlaceSource,
} from '../types.ts'
import { Refusal } from './kit.ts'

// The names the secrets have among the site's secrets.
export const IP_SECRETS: Record<IpSecretName, string> = {
  ipinfo: 'ipinfo.token',
  maxmind: 'maxmind.licenseKey',
  ip2location: 'ip2location.key',
  ipregistry: 'ipregistry.key',
  ipgeolocation: 'ipgeolocation.key',
  ipdata: 'ipdata.key',
  custom: 'ipPlaces.onlineSecret',
  database: 'ipPlaces.databaseSecret',
}

export interface IpPlacesRec {
  settings: IpPlacesSettings
  database: IpPlacesDatabase | null
  automatic: 'on' | 'off' | 'local'
  lastTry: { at: string; error: IpPlacesError | null } | null
  nextTry: string | null
  // A fetch was asked for and the state has not been read since.
  running: boolean
  // How the next fetch fails; null: it succeeds.
  updateError: IpPlacesError | null
}

export function databaseOf(source: PlaceSource, at: string, credit = ''): IpPlacesDatabase {
  const city = source !== 'dbip-country' && source !== 'ipinfo-lite'
  return {
    credit: source === 'own' || source === 'url' ? credit : '',
    source,
    granularity: city ? 'city' : 'country',
    built: '2026-12-01T06:40:00Z',
    fetched: at,
    bytes: city ? 125_263_009 : 8_388_608,
  }
}

export const newIpPlaces = (): IpPlacesRec => ({
  settings: {
    database: { source: 'dbip-city', automatic: true, address: '', header: '', credit: '' },
    online: { on: false, provider: 'ipinfo', address: '', header: '', credit: '', fields: {} },
    maxmindAccount: '',
    mail: true,
  },
  database: databaseOf('dbip-city', '2026-12-02T03:10:00Z'),
  automatic: 'on',
  lastTry: { at: '2026-12-02T03:10:00Z', error: null },
  nextTry: '2027-01-01T08:00:00Z',
  running: false,
  updateError: null,
})

// Names in Chinese and in English; the database's own, so as it has them.
const PLACES: Record<string, [string, [string, string], [string, string]]> = {
  '203.0.113.7': ['JP', ['东京', 'Tokyo'], ['千代田', 'Chiyoda']],
  '203.0.113.80': ['SG', ['Singapore', 'Singapore'], ['Singapore', 'Singapore']],
  '198.51.100.20': ['DE', ['萨克森', 'Saxony'], ['莱比锡', 'Leipzig']],
  '198.51.100.45': ['US', ['北卡罗来纳州', 'North Carolina'], ['温斯顿-塞勒姆', 'Winston-Salem']],
  '192.0.2.10': ['GB', ['北爱尔兰', 'Northern Ireland'], ['纽敦阿比', 'Newtownabbey and Carrickfergus']],
  '2001:db8::17': ['CA', ['不列颠哥伦比亚省', 'British Columbia'], ['温哥华', 'Vancouver']],
}

const PRIVATE =
  /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|f[cd]|fe80:)/i

export function placeOf(ip: string, chinese: boolean, database: IpPlacesDatabase | null): AuditPlace | undefined {
  if (ip === '') return undefined
  if (PRIVATE.test(ip)) return { private: true }
  const p = database ? PLACES[ip] : undefined
  if (!p) return undefined
  if (database!.granularity === 'country') return { country: p[0] }
  const i = chinese ? 0 : 1
  return { country: p[0], region: p[1][i], city: p[2][i] }
}

const NAMES: Record<Exclude<OnlineProvider, 'custom'>, string> = {
  ipinfo: 'ipinfo.io',
  geolite: 'MaxMind GeoLite',
  'geoip-city': 'MaxMind GeoIP City Plus',
  'geoip-insights': 'MaxMind GeoIP Insights',
  ip2location: 'IP2Location.io',
  ipregistry: 'Ipregistry',
  ipgeolocation: 'ipgeolocation.io',
  ipdata: 'ipdata',
}

type Said = Pick<IpDetails, 'place' | 'network' | 'hostname' | 'marks' | 'service'>

// What each source says, each as much as its shape holds. ipinfo.io: everything for the addresses of 203.0.113.0/24 (a
// paid plan), the network and the country for the others (the free one). 192.0.2.10: no source knows anything of it.
function saidOf(provider: OnlineProvider, ip: string): Said {
  if (ip === '192.0.2.10') return {}
  const country = PLACES[ip]?.[0] ?? 'JP'
  const city = { country, region: 'Tokyo', city: 'Chiyoda', postalCode: '100-0001', latitude: 35.69, longitude: 139.75 }
  const network = { asn: 'AS64500', name: 'Example Networks', domain: 'example.net' }
  switch (provider) {
    case 'ipinfo':
      if (!ip.startsWith('203.0.113.'))
        return { place: { country }, network: { asn: 'AS64501', name: 'Example Carrier', domain: 'example.org' } }
      return {
        place: { ...city, timezone: 'Asia/Tokyo' },
        network: { ...network, type: 'isp' },
        hostname: 'host7.example.net',
        marks: ['hosting', 'vpn'],
        service: 'Example VPN',
      }
    case 'geolite':
      return { place: { ...city, timezone: 'Asia/Tokyo' }, network: { asn: network.asn, name: network.name } }
    case 'geoip-city':
      return { place: { ...city, timezone: 'Asia/Tokyo' }, network: { ...network, type: 'business' } }
    case 'geoip-insights':
      return {
        place: city,
        network: { ...network, type: 'hosting' },
        marks: ['hosting', 'vpn'],
        service: 'Example VPN',
      }
    case 'ip2location':
      return { place: { ...city, timezone: 'UTC+09:00' }, network: { ...network, type: 'isp' }, marks: ['proxy'] }
    case 'ipregistry':
      return {
        place: city,
        network: { ...network, type: 'hosting' },
        hostname: 'host7.example.net',
        marks: ['hosting'],
      }
    case 'ipgeolocation':
      return { place: { ...city, timezone: 'Asia/Tokyo' }, network, hostname: 'host7.example.net' }
    case 'ipdata':
      return { place: city, network: { ...network, type: 'isp' }, marks: ['mobile'] }
    case 'custom':
      return { place: { country, region: 'Tokyo', city: 'Chiyoda' }, network, marks: ['vpn'] }
  }
}

export function detailsOf(ip: string, asked: string, online: IpPlacesSettings['online']): IpDetails {
  const p = online.provider
  const custom = p === 'custom'
  return {
    ip,
    provider: p,
    source: custom ? new URL(online.address).host : NAMES[p],
    credit: custom ? online.credit : '',
    asked,
    ...saidOf(p, ip),
  }
}

const needsSecret = (s: { address: string; header: string }) => !!s.header || s.address.includes('{key}')

export function hasSecretFor(s: IpPlacesSettings, stored: (name: IpSecretName) => boolean): { field: string } | null {
  const o = s.online
  if (o.provider === 'geolite' || o.provider === 'geoip-city' || o.provider === 'geoip-insights') {
    if (!s.maxmindAccount) return { field: 'maxmindAccount' }
    return stored('maxmind') ? null : { field: 'secrets.maxmind' }
  }
  if (o.provider === 'ipregistry' || o.provider === 'ipgeolocation' || o.provider === 'ipdata')
    return stored(o.provider) ? null : { field: `secrets.${o.provider}` }
  if (o.provider === 'custom' && needsSecret(o) && !stored('custom')) return { field: 'secrets.custom' }
  return null
}

function invalid(field: string, reason?: string): never {
  throw new Refusal(400, 'invalid', `${field} is invalid.`, { field, ...(reason ? { reason } : {}) })
}

const count = (text: string, part: string) => text.split(part).length - 1

// The refusals of PUT and of the test (docs/api.md): everything is checked before anything is stored.
export function checkPlaces(
  cur: IpPlacesSettings,
  next: IpPlacesSettings,
  secrets: NonNullable<IpPlacesInput['secrets']>,
  stored: (name: IpSecretName) => boolean,
  test: boolean,
) {
  const has = (name: IpSecretName) => (name in secrets ? secrets[name] !== null : stored(name))
  if (!/^\d{0,20}$/.test(next.maxmindAccount)) invalid('maxmindAccount')
  for (const part of ['database', 'online'] as const) {
    const s = next[part]
    const secret = part === 'database' ? 'database' : 'custom'
    const chosen = part === 'database' ? next.database.source === 'url' : next.online.provider === 'custom'
    if (!s.address) {
      if (chosen) invalid(`${part}.address`)
    } else {
      const filled = s.address.replaceAll('{ip}', 'x').replaceAll('{key}', 'x')
      if (!URL.canParse(filled)) invalid(`${part}.address`)
      const url = new URL(filled)
      if (url.protocol !== 'https:' || url.username || url.hash) invalid(`${part}.address`)
      if (/^(localhost|127\.|10\.|192\.168\.|\[::1\])/.test(url.hostname)) invalid(`${part}.address`, 'host_not_public')
      if (count(s.address, '{ip}') !== (part === 'online' ? 1 : 0)) invalid(`${part}.address`)
      if (count(s.address, '{key}') > 1) invalid(`${part}.address`)
    }
    if (s.header && s.address.includes('{key}')) invalid(`${part}.header`)
    const moved = s.address !== cur[part].address || s.header !== cur[part].header
    if (moved && stored(secret) && !(secret in secrets))
      throw new Refusal(400, 'ip_places_secret_again', 'Give the secret again.', { field: `secrets.${secret}` })
    if (!needsSecret(s) && secrets[secret]) invalid(`secrets.${secret}`)
  }
  const missing = (field: string) => {
    throw new Refusal(400, 'ip_places_key_required', 'The source needs a key.', { field })
  }
  const d = next.database
  if (d.source === 'maxmind-city') {
    if (!next.maxmindAccount) missing('maxmindAccount')
    if (!has('maxmind')) missing('secrets.maxmind')
  }
  if (d.source === 'ipinfo-lite' && !has('ipinfo')) missing('secrets.ipinfo')
  if (d.source === 'url' && needsSecret(d) && !has('database')) missing('secrets.database')
  const online = next.online.on || test ? hasSecretFor(next, has) : null
  if (online) missing(online.field)
}

// The test of a source: the one secret `wrong` is refused, as a source refuses a key it does not know.
export function testOf(
  next: IpPlacesSettings,
  secrets: NonNullable<IpPlacesInput['secrets']>,
  at: string,
): IpPlacesTest {
  const p = next.online.provider
  const refused = Object.values(secrets).includes('wrong')
  const answer =
    p === 'custom'
      ? {
          answer: [
            { path: 'geo.cc', value: 'JP' },
            { path: 'geo.location.administrative_area_level_1.name_in_english', value: 'Tokyo' },
            { path: 'network.autonomous_system.organization', value: 'Example Networks' },
            { path: 'network.autonomous_system.number', value: '64500' },
            { path: 'request.key', value: '•••' },
            { path: 'risk.vpn', value: 'true' },
          ],
        }
      : {}
  if (refused) return { ok: false, status: p === 'ipdata' ? 403 : 401, error: 'ip_details_token', ...answer }
  return { ok: true, status: 200, details: detailsOf('203.0.113.7', at, next.online), ...answer }
}
