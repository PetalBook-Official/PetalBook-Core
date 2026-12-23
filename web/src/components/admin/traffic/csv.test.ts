import { describe, expect, it } from 'vitest'
import type { TrafficSite } from '@/api/types'
import { tp } from '@/i18n/publish'
import { csvCell, csvName, trafficCsv } from './csv'

const site = (patch: Partial<TrafficSite>): TrafficSite => ({
  space: 'S',
  name: 'Shop',
  icon: null,
  tenant: 'T',
  slug: 'shop',
  url: 'https://notes.example.test/p/shop/',
  down: false,
  downBy: null,
  now: { sent: 2048, pictures: 1024, downloads: 0, views: 3 },
  before: { sent: 1024, pictures: 0, downloads: 0, views: 1 },
  days: [],
  ...patch,
})

describe('the CSV of the public sites', () => {
  it('quotes commas, quotes and line breaks', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('say "hi"')).toBe('"say ""hi"""')
    expect(csvCell('one\ntwo')).toBe('"one\ntwo"')
    expect(csvCell('one\rtwo')).toBe('"one\rtwo"')
    expect(csvCell('plain')).toBe('plain')
  })

  it('keeps a spreadsheet from reading a text as a formula', () => {
    for (const s of ['=1+1', '+1', '-1', '@a', '\tx'])
      expect(csvCell(s).replace(/^"/, '')).toBe(`'${s}`.replace(/"$/, ''))
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"')
    expect(csvCell(42)).toBe('42')
  })

  it('has a header, then a row a site with its numbers in bytes', () => {
    const lines = trafficCsv(
      [site({}), site({ name: '=cmd', before: null, down: true, slug: '', url: '' })],
      () => 'Acme',
    )
      .replace(/^\uFEFF/, '')
      .split('\r\n')
    const c = tp.traffic.csv
    expect(lines[0].split(',')[0]).toBe(c.space)
    expect(lines[0]).toContain(c.sent)
    expect(lines[1]).toBe(
      `S,Shop,Acme,shop,https://notes.example.test/p/shop/,${tp.traffic.drawer.publicNow},2048,1024,0,3,1024`,
    )
    expect(lines[2]).toBe(`S,'=cmd,Acme,,,${tp.admin.badge},2048,1024,0,3,`)
    expect(lines).toHaveLength(4)
  })

  it('names the file by the period and the day', () => {
    expect(csvName('days7', '2026-12-22')).toBe('public-traffic-days7-2026-12-22.csv')
  })
})
