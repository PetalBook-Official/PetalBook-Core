import { describe, expect, it } from 'vitest'
import type { GeneralWho, PageSharing } from '@/api/types'
import { linkToCopy, linkToSend } from './pageAddress'

const own = 'https://book.example/s/a/p/1'
const link = 'https://book.example/l/1#k3y'
const sharing = (who: GeneralWho, more: Partial<PageSharing> = {}): PageSharing =>
  ({
    organization: { id: 'o', name: 'Acme' },
    general: { who, access: who === 'members' ? '' : 'read' },
    inEffect: { who, access: 'read' },
    link: who === 'signedIn' || who === 'anyone' ? { url: link, ends: null, opened: 0 } : null,
    site: { offered: true, on: false, url: '', slug: '', withheld: [] },
    ...more,
  }) as PageSharing

describe('the address that is sent', () => {
  it('is what "Copy link" copies at every step of access, and says who can open it', () => {
    for (const [who, url, reach] of [
      ['members', own, 'members'],
      ['organization', own, 'organization'],
      ['signedIn', link, 'signedIn'],
      ['anyone', link, 'anyone'],
    ] as const) {
      expect(linkToCopy(sharing(who), own)).toBe(url)
      expect(linkToSend(sharing(who), own)).toEqual({ url, reach })
    }
    const site = sharing('anyone', {
      site: { offered: true, on: true, url: 'https://book.example/p/x', slug: 'x', withheld: [] },
    })
    expect(linkToCopy(site, own)).toBe(site.site.url)
    expect(linkToSend(site, own)).toEqual({ url: site.site.url, reach: 'anyone' })
  })

  it("is the page's own where the link may not be seen, for those with access", () => {
    const hidden = sharing('anyone', { link: { url: '', ends: null, opened: 0 } })
    expect(linkToCopy(hidden, own)).toBeNull()
    expect(linkToSend(hidden, own)).toEqual({ url: own, reach: 'members' })
  })

  it('is said to open for whom it does now', () => {
    const closed = sharing('anyone', { inEffect: { who: 'members', access: '' } })
    expect(linkToSend(closed, own)?.reach).toBe('members')
  })

  it('is not known without the sharing, and published pages of a server without accounts are for anyone', () => {
    expect(linkToSend(undefined, own)).toEqual({ url: own, reach: 'unknown' })
    expect(linkToSend(undefined, own, 'https://book.example/p/x')?.reach).toBe('anyone')
  })

  it('is none where there is no address for others, and never an inner one', () => {
    expect(linkToSend(undefined, null)).toBeNull()
    for (const inner of [
      'petalbook://app/s/a/p/1',
      'http://127.0.0.1:5575/s/a',
      'http://localhost:3000/s/a',
      'https://book.example/device/api/x',
      'blob:https://book.example/1',
      '/device/s/a',
    ])
      expect(linkToSend(undefined, inner)).toBeNull()
  })
})
