// The places of addresses (docs/api.md, "Places of addresses"): a table from example addresses to places, the database
// the server holds and how its update goes, and what the provider says of an address. It looks nothing up.

import type { AuditPlace, IpDetails, IpPlacesDatabase, IpPlacesError, PlaceSource } from '../types.ts'

export interface IpPlacesRec {
  database: IpPlacesDatabase | null
  automatic: 'on' | 'off' | 'local'
  lastTry: { at: string; error: IpPlacesError | null } | null
  nextTry: string | null
  // A fetch was asked for and the state has not been read since.
  running: boolean
  // How the next fetch fails; null: it succeeds.
  updateError: IpPlacesError | null
}

export function databaseOf(source: PlaceSource, at: string): IpPlacesDatabase {
  const city = source === 'dbip-city' || source === 'maxmind-city' || source === 'own'
  return {
    source,
    granularity: city ? 'city' : 'country',
    built: '2026-12-01T06:40:00Z',
    fetched: at,
    bytes: city ? 125_263_009 : 8_388_608,
  }
}

export const newIpPlaces = (): IpPlacesRec => ({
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

// What ipinfo.io says: everything for the addresses of 203.0.113.0/24 (a paid plan), the network and the country for the
// others (the free one).
export function detailsOf(ip: string, asked: string): IpDetails {
  const country = PLACES[ip]?.[0] ?? 'JP'
  if (!ip.startsWith('203.0.113.'))
    return {
      ip,
      provider: 'ipinfo',
      asked,
      place: { country },
      network: { asn: 'AS64501', name: 'Example Carrier', domain: 'example.org' },
    }
  return {
    ip,
    provider: 'ipinfo',
    asked,
    place: {
      country,
      region: 'Tokyo',
      city: 'Chiyoda',
      postalCode: '100-0001',
      latitude: 35.69,
      longitude: 139.75,
      timezone: 'Asia/Tokyo',
    },
    network: { asn: 'AS64500', name: 'Example Networks', domain: 'example.net', type: 'isp' },
    hostname: 'host7.example.net',
    marks: ['hosting', 'vpn'],
    service: 'Example VPN',
  }
}
