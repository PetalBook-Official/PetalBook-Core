// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import type { SiteLink } from '@/api/types'
import { content } from '@/i18n/current'
import { tmo } from '@/i18n/moderation'
import { to } from '@/i18n/onboard'
import { fewLinks } from './fewLinks'
import { keepLinks, lastLinks, linkHref, linkName, readLinks } from './siteLinks'

const other = content === 'zh-CN' ? 'en-US' : 'zh-CN'
const link = (part: Partial<SiteLink> = {}): SiteLink => ({
  id: 'A',
  kind: 'own',
  names: { 'zh-CN': '状态', 'en-US': 'Status' },
  icon: '',
  url: 'https://status.example.test/',
  places: { menu: 'label' },
  ...part,
})

beforeEach(() => localStorage.clear())

describe('a link of the site', () => {
  it('goes by its name in the language of the page, else by the other one', () => {
    expect(linkName(link())).toBe(link().names[content])
    const one = { [content]: '', [other]: 'X' } as SiteLink['names']
    expect(linkName(link({ names: one }))).toBe('X')
  })

  it('goes, built in, by its usual name rather than by one in the other language', () => {
    const one = { [content]: '', [other]: 'X' } as SiteLink['names']
    expect(linkName(link({ kind: 'rules', names: one }))).toBe(tmo.rules.title)
    expect(linkName(link({ kind: 'rules' }))).toBe(link().names[content])
  })

  it('to download the apps goes by its usual name', () => {
    expect(linkName(link({ kind: 'apps', names: { 'zh-CN': '', 'en-US': '' } }))).toBe(to.help.apps)
  })

  it('leads, for the rules without an address, to the page the app brings', () => {
    expect(linkHref(link({ kind: 'rules', url: '' }), 'acme')).toBe('/rules?tenant=acme')
    expect(linkHref(link({ kind: 'rules' }), 'acme')).toBe('https://status.example.test/')
  })
})

describe('what the device remembers', () => {
  it('is what was kept', () => {
    expect(lastLinks()).toBeNull()
    keepLinks([link(), link({ id: 'rules', kind: 'rules', url: '' })])
    expect(lastLinks()).toHaveLength(2)
  })

  it('is nothing at all where one entry is not a link the server would take', () => {
    for (const bad of [
      { url: 'javascript:alert(1)' },
      { url: '' },
      { names: {} },
      { icon: 3 },
      { places: ['menu'] as unknown },
      { places: undefined },
    ])
      expect(readLinks([link(), { ...link(), ...bad }])).toBeNull()
    expect(readLinks('x')).toBeNull()
    expect(readLinks([null])).toBeNull()
  })

  it('has the link to the apps from the first frame, with an https page alone', () => {
    const apps = link({ id: 'apps', kind: 'apps', url: 'https://example.test/download/' })
    keepLinks([apps])
    expect(lastLinks()).toEqual([apps])
    for (const url of ['', 'mailto:it@example.test']) expect(readLinks([{ ...apps, url }])).toBeNull()
  })

  it('leaves out a kind it does not know, whatever else that entry has, and keeps the others', () => {
    const newer = { ...link(), id: 'B', kind: 'changelog', url: 'app://somewhere', names: undefined }
    expect(readLinks([newer, link()])).toEqual([link()])
  })

  // A later server may have places and looks this build does not know.
  it('leaves out a place it does not know, and shows an unknown look with the name', () => {
    const places = { menu: 'icon', sidebar: 'label', signIn: 'icon', shared: 'big', footer: 'label' }
    expect(readLinks([{ ...link(), places }])![0].places).toEqual({
      menu: 'label',
      sidebar: 'icon',
      signIn: 'icon',
      shared: 'label',
    })
  })
})

it('one link more than fits is shown rather than put behind an entry of its own', () => {
  expect(fewLinks([1, 2, 3, 4], 3).rest).toEqual([])
  expect(fewLinks([1, 2, 3, 4, 5], 3)).toEqual({ first: [1, 2, 3], rest: [4, 5] })
})
