// The place of an address in words (docs/api.md, "Places of addresses"): the country's name is made here from its code,
// in the reader's language; region and city are the database's names. No flags.

import type { AuditPlace, OnlineProvider, PlaceSource } from '@/api/types'
import { lang } from '@/i18n/current'
import { tip } from '@/i18n/ipPlaces'

const names = new Map<string, Intl.DisplayNames>()

export function countryName(code: string, language: string = lang): string {
  let n = names.get(language)
  if (!n) {
    n = new Intl.DisplayNames([language], { type: 'region' })
    names.set(language, n)
  }
  try {
    return n.of(code) ?? code
  } catch {
    // Not a code at all.
    return code
  }
}

// English writes from the city outwards with commas, Chinese from the country inwards with spaces. A part that says what
// the one before it says is left out (Tokyo, Tokyo). `country` is the part at the end that a cut line must keep: empty
// where the country comes first, or is all there is.
export function placeParts(place: AuditPlace, language: string = lang): { head: string; country: string } {
  if (place.private) return { head: tip.privateNetwork, country: '' }
  const name = place.country ? countryName(place.country, language) : ''
  const parts: string[] = []
  for (const p of [name, place.region, place.city]) if (p && p !== parts.at(-1)) parts.push(p)
  if (language.startsWith('zh')) return { head: parts.join(' '), country: '' }
  parts.reverse()
  const country = name && parts.length > 1 ? parts.pop()! : ''
  return { head: parts.join(', '), country }
}

export function placeText(place: AuditPlace, language: string = lang): string {
  const { head, country } = placeParts(place, language)
  return country ? `${head}, ${country}` : head
}

export interface Attribution {
  // The license's own words, never translated; `link` is the part of them that is the link. A line an administrator
  // wrote has neither link nor address.
  text: string
  link: string
  href: string
}

const linked = (text: string, href: string, link: string = text): Attribution => ({ text, link, href })
const plain = (text: string | undefined): Attribution | null => (text ? { text, link: '', href: '' } : null)

const DBIP = linked('IP Geolocation by DB-IP', 'https://db-ip.com')
const GEOLITE = linked(
  'This product includes GeoLite Data created by MaxMind, available from https://www.maxmind.com',
  'https://www.maxmind.com',
  'https://www.maxmind.com',
)
const GEOIP = linked('MaxMind GeoIP', 'https://www.maxmind.com')
const IPINFO = linked('IP address data powered by IPinfo', 'https://ipinfo.io')

// The line of the database in use; `credit` is what an administrator wrote for an own file or address.
export function attribution(source: PlaceSource | null | undefined, credit?: string): Attribution | null {
  switch (source) {
    case 'dbip-city':
    case 'dbip-country':
      return DBIP
    case 'maxmind-city':
      return GEOLITE
    case 'ipinfo-lite':
      return IPINFO
    case 'own':
    case 'url':
      return plain(credit)
    default:
      return null
  }
}

// The line under what an online source said.
export function detailsCredit(provider: OnlineProvider, credit: string, siteName: string): Attribution | null {
  switch (provider) {
    case 'ipinfo':
      return IPINFO
    case 'geolite':
      return GEOLITE
    case 'geoip-city':
    case 'geoip-insights':
      return GEOIP
    case 'ip2location':
      return linked(
        `${siteName} uses IP2Location.io IP geolocation web service`,
        'https://www.ip2location.io',
        'IP2Location.io',
      )
    case 'ipregistry':
      return linked('IP data by Ipregistry', 'https://ipregistry.co')
    case 'ipgeolocation':
      return linked('IP data by ipgeolocation.io', 'https://ipgeolocation.io')
    case 'ipdata':
      return linked('IP data by ipdata', 'https://ipdata.co')
    case 'custom':
      return plain(credit)
    default:
      return null
  }
}
