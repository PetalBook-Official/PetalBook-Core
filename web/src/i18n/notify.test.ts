import { describe, expect, it } from 'vitest'
import kinds from './notifyKinds.json'
import { notifyEn } from './notify/en-US'
import { notifyZhCN } from './notify/zh-CN'
import { NOTIFY_KINDS } from '@/api/types'
import { describeNotification } from '@/components/notifications/notifyText'
import { tn } from './notify'

// notifyKinds.json is written by a Go test (client/userstate/notifykinds_test.go) from userstate.NotifyKindNames, so a kind added
// there fails this test until the web app lists it, filters by it and has its sentence in both languages.
describe('the notification kinds of the server', () => {
  it('are the kinds the web app lists', () => {
    expect([...NOTIFY_KINDS]).toEqual(kinds)
  })

  for (const [name, table] of [
    ['zh-CN', notifyZhCN],
    ['en', notifyEn],
  ] as const) {
    it(`${name} has a filter for every kind`, () => {
      const filters = table.filters as Record<string, string>
      expect(kinds.filter((k) => !filters[k]?.trim())).toEqual([])
    })
  }

  it('each has a sentence of its own, not the plain notice of an unknown kind', () => {
    for (const kind of kinds) {
      const d = describeNotification({
        id: '1',
        kind,
        ref: 'SP',
        payload: {
          space: 'Team',
          by: 'Ada',
          email: 'a@example.test',
          fields: ['name'],
          role: 'editor',
          counts: {},
          total: 1,
        },
        at: '2026-11-25T08:00:00Z',
        read: false,
      })
      expect(d.title, kind).not.toBe(tn.items.unknown)
      expect(d.title.trim(), kind).not.toBe('')
    }
  })
})

describe('the notices of a limit', () => {
  const item = (kind: string, payload: Record<string, unknown>) =>
    describeNotification({ id: '1', kind, ref: '0000000000', payload, at: '2026-12-01T08:00:00Z', read: false })

  it('say which limit, whose, how much, and lead to where the usage is', () => {
    const near = item('quota_near', {
      quota: 'bytes',
      scope: 'person',
      limit: 10 * 1024 * 1024,
      used: 8.5 * 1024 * 1024,
      tenant: 'Globex',
    })
    expect(near.title).toBe(tn.items.quotaNear.title(tn.items.quotaWhat.bytes, 'person'))
    expect(near.body).toContain('8.5 MB')
    expect(near.body).toContain('10 MB')
    expect(near.body).toContain('Globex')
    expect(near.to).toBe('/settings/storage?part=cloud')
    const over = item('quota_over', { quota: 'pages', scope: 'tenant', limit: 1000, used: 1200, tenant: 'Globex' })
    expect(over.title).toBe(tn.items.quotaOver.title(tn.items.quotaWhat.pages, 'tenant'))
    expect(over.body).toContain('1,200')
    expect(over.to).toBe('/admin/storage/usage')
    const all = item('quota_near', { quota: 'spaces', scope: 'person', limit: 3, used: 3, tenant: '' })
    expect(all.title).toBe(tn.items.quotaNear.spacesTitle('person'))
    expect(all.body).toBe(tn.items.quotaNear.spaces('3', ''))
    expect(all.to).toBe('/spaces')
    expect(near.body + all.body).not.toContain('%')
    // The number of spaces has its own sentence: nothing becomes read only for it.
    expect(item('quota_over', { quota: 'spaces', scope: 'person', limit: 3, used: 3, tenant: '' }).body).toBe(
      tn.items.quotaOver.spaces('3', '3', ''),
    )
  })
})
