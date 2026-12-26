// The place of an address in words (docs/api.md, "Places of addresses"): the country's name is made here from its code,
// in the reader's language; region and city are the database's names. No flags.

import type { AuditPlace, PlaceSource } from '@/api/types'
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
// the one before it says is left out (Tokyo, Tokyo).
export function placeText(place: AuditPlace, language: string = lang): string {
  if (place.private) return tip.privateNetwork
  const parts: string[] = []
  for (const p of [place.country && countryName(place.country, language), place.region, place.city])
    if (p && p !== parts.at(-1)) parts.push(p)
  return language.startsWith('zh') ? parts.join(' ') : parts.reverse().join(', ')
}

export interface Attribution {
  // The license's own words, never translated; `link` is the part of them that is the link.
  text: string
  link: string
  href: string
}

export function attribution(source: PlaceSource | null | undefined): Attribution | null {
  switch (source) {
    case 'dbip-city':
    case 'dbip-country':
      return { text: 'IP Geolocation by DB-IP', link: 'IP Geolocation by DB-IP', href: 'https://db-ip.com' }
    case 'maxmind-city':
      return {
        text: 'This product includes GeoLite Data created by MaxMind, available from https://www.maxmind.com',
        link: 'https://www.maxmind.com',
        href: 'https://www.maxmind.com',
      }
    case 'ipinfo-lite':
      return {
        text: 'IP address data powered by IPinfo',
        link: 'IP address data powered by IPinfo',
        href: 'https://ipinfo.io',
      }
    default:
      return null
  }
}
