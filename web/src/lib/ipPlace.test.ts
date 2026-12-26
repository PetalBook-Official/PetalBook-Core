import { describe, expect, it } from 'vitest'
import { attribution, detailsCredit, placeText } from './ipPlace'
import { tip } from '@/i18n/ipPlaces'

describe('the place of an address in words', () => {
  const chiyoda = { country: 'JP', region: 'Tokyo', city: 'Chiyoda' }

  it('writes from the city outwards in English and from the country inwards in Chinese', () => {
    expect(placeText(chiyoda, 'en-US')).toBe('Chiyoda, Tokyo, Japan')
    expect(placeText({ country: 'JP', region: '东京', city: '千代田' }, 'zh-CN')).toBe('日本 东京 千代田')
  })

  it('leaves out a part that says what the one before it says', () => {
    expect(placeText({ country: 'JP', region: 'Tokyo', city: 'Tokyo' }, 'en-US')).toBe('Tokyo, Japan')
    expect(placeText({ country: 'SG', region: 'Singapore', city: 'Singapore' }, 'en-US')).toBe('Singapore')
  })

  it('writes what there is, a code with no name as it is, and a private address as such', () => {
    expect(placeText({ country: 'DE' }, 'en-US')).toBe('Germany')
    expect(placeText({ city: 'Leipzig' }, 'en-US')).toBe('Leipzig')
    expect(placeText({ country: 'QQ' }, 'en-US')).toBe('QQ')
    expect(placeText({ private: true })).toBe(tip.privateNetwork)
  })

  it('has the license line of each source, and none for an own file', () => {
    expect(attribution('dbip-city')?.text).toBe('IP Geolocation by DB-IP')
    expect(attribution('maxmind-city')?.href).toBe('https://www.maxmind.com')
    expect(attribution('ipinfo-lite')?.text).toBe('IP address data powered by IPinfo')
    expect(attribution('own')).toBeNull()
    expect(attribution(null)).toBeNull()
    expect(attribution('url', 'Data by Example')?.text).toBe('Data by Example')
  })

  it('has the line under what each online source said', () => {
    expect(detailsCredit('ip2location', '', 'notes.example.com')?.text).toBe(
      'notes.example.com uses IP2Location.io IP geolocation web service',
    )
    expect(detailsCredit('geoip-insights', '', '')?.text).toBe('MaxMind GeoIP')
    expect(detailsCredit('custom', '', '')).toBeNull()
    expect(detailsCredit('custom', 'By us', '')?.href).toBe('')
  })
})
