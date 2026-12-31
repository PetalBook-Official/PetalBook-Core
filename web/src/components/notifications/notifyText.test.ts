import { describe, expect, it } from 'vitest'
import { settingsPath } from '@/components/settings/sections'
import { ttp } from '@/i18n/thirdParty'
import { notifyEn } from '@/i18n/notify/en-US'
import { notifyZhCN } from '@/i18n/notify/zh-CN'
import { longDate } from '@/lib/time'
import { formatBytes } from '@/lib/bytes'
import { tmo } from '@/i18n/moderation'
import { tmx } from '@/i18n/myExports'
import { tn } from '@/i18n/notify'
import { tsg } from '@/i18n/safeguards'
import { describeNotification } from './notifyText'

const note = (kind: string, payload: Record<string, unknown>) => ({
  id: '1',
  kind,
  ref: '',
  payload,
  at: '2026-11-25T08:00:00Z',
  read: false,
})

describe('the notice that an address moved', () => {
  it('names the address and leads to the profile', () => {
    const d = describeNotification(note('email_released', { email: 'tang@example.test' }))
    expect(d.title).toBe(tn.items.emailReleased.title('tang@example.test'))
    expect(d.title).toContain('tang@example.test')
    expect(d.body).toBe(tn.items.emailReleased.body)
    expect(d.to).toBe('/settings/profile')
  })
})

describe('the notice that someone changed the account', () => {
  it('names who and which fields, never a value', () => {
    const d = describeNotification(note('account_changed', { fields: ['name', 'email'], by: 'Ada' }))
    expect(d.title).toBe(tn.items.accountChanged.title('Ada'))
    expect(d.title).toContain('Ada')
    expect(d.body).toBe(
      tn.items.accountChanged.body(
        [tn.items.accountChanged.fields.name, tn.items.accountChanged.fields.email].join(tn.items.accountChanged.join),
      ),
    )
    expect(d.title).not.toBe(tn.items.unknown)
  })
})

describe('the notice that the deletion of the account was canceled', () => {
  it('says why it was to be deleted, and leads to the ways to sign in', () => {
    const d = describeNotification(note('account_deletion_canceled', { cause: 'apple' }))
    expect(d.title).toBe(tn.items.deletionCanceled.title)
    expect(d.body).toBe(tn.items.deletionCanceled.body)
    expect(d.to).toBe('/settings/security')
  })
})

describe('the notice of a temporary password', () => {
  it('names who set it', () => {
    const d = describeNotification(note('password_set', { by: 'Ada' }))
    expect(d.title).toBe(tn.items.passwordSet.title('Ada'))
    expect(d.title).toContain('Ada')
    expect(d.body).toBe(tn.items.passwordSet.body)
  })
})

describe('the notice that a linked account needs connecting again', () => {
  it('names the provider and the account and leads to the connections', () => {
    const d = describeNotification(note('link_reauth', { provider: 'main', name: 'Codeberg', login: 'tang-h' }))
    expect(d.title).toBe(tn.items.linkReauth.title('Codeberg'))
    expect(d.body).toBe(tn.items.linkReauth.body('tang-h'))
    expect(d.title).toContain('Codeberg')
    expect(d.to).toBe('/settings/connections')
  })

  it('falls back to the provider id when the name is missing', () => {
    expect(describeNotification(note('link_reauth', { provider: 'main' })).title).toContain('main')
  })
})

describe('the notice that a space was fetched again', () => {
  it('names the space, says what was kept, and leads to the space', () => {
    const kept = describeNotification({
      ...note('space_refetched', { space: 'Tang', files: 2, ref: 'refs/x' }),
      ref: 'SP1',
    })
    expect(kept.title).toBe(tn.items.refetched.title('Tang'))
    expect(kept.body).toBe(tn.items.refetched.kept(2))
    expect(kept.to).toContain('SP1')
    const nothing = describeNotification({
      ...note('space_refetched', { space: 'Tang', files: 0, ref: '' }),
      ref: 'SP1',
    })
    expect(nothing.body).toBe(tn.items.refetched.nothing)
  })

  it('says what could not be kept, alone or beside what was', () => {
    const only = describeNotification({
      ...note('space_refetched', { space: 'Tang', files: 0, unkept: 1, ref: '' }),
      ref: 'SP1',
    })
    expect(only.body).toBe(tn.items.refetched.lost + tn.items.refetched.unkept(1))
    const both = describeNotification({
      ...note('space_refetched', { space: 'Tang', files: 2, unkept: 3, ref: 'refs/x' }),
      ref: 'SP1',
    })
    expect(both.body).toBe(tn.items.refetched.kept(2) + tn.items.refetched.unkept(3))
  })
})

describe('the notice that attachments were cleaned up on their own', () => {
  it('names the space, counts the files and leads to the check page, where the undo is', () => {
    const d = describeNotification({
      ...note('attachments_auto_removed', { space: 'Tang', count: 3, bytes: 2048 }),
      ref: 'SP1',
    })
    expect(d.title).toBe(tn.items.autoRemoved.title('Tang'))
    expect(d.body).toBe(tn.items.autoRemoved.body(3, '2 KB'))
    expect(d.to).toBe('/s/SP1/check')
  })
})

describe('the notice that an offline copy is to be removed', () => {
  it('names the space and the device, and says so when changes are lost with it', () => {
    const of = (unsent: number) =>
      describeNotification({
        ...note('offline_copy_removal', { space: 'SP1', name: 'Handbook', device: 'My phone', unsent }),
        ref: 'SP1',
      })
    expect(of(0).title).toBe(tn.items.offlineCopyRemoval.title('Handbook'))
    expect(of(0).body).toBe(tn.items.offlineCopyRemoval.body('My phone', false))
    expect(of(2).body).toBe(tn.items.offlineCopyRemoval.body('My phone', true))
    expect(of(2).body).not.toBe(of(0).body)
  })
})

describe('the notice that a space moved to another organization', () => {
  const moved = (removed: boolean) =>
    describeNotification({
      ...note('space_moved_tenant', { space: 'Handbook', from: 'Acme', to: 'Globex', removed }),
      ref: 'SP1',
    })

  it('names the space and both organizations, and leads into the space while the person can still open it', () => {
    const d = moved(false)
    expect(d.title).toBe(tn.items.spaceMoved.title('Handbook', 'Acme', 'Globex', false))
    for (const part of ['Handbook', 'Acme', 'Globex']) expect(d.title).toContain(part)
    expect(d.to).toContain('SP1')
  })

  it('says so when the person lost their place, and leads nowhere', () => {
    const d = moved(true)
    expect(d.title).toBe(tn.items.spaceMoved.title('Handbook', 'Acme', 'Globex', true))
    expect(d.title).not.toBe(moved(false).title)
    expect(d.to).toBe('')
  })
})

describe('the notice that an organization was merged into another', () => {
  it('names both organizations', () => {
    const d = describeNotification({ ...note('tenant_merged', { from: 'Acme', to: 'Globex' }), ref: 'T1' })
    expect(d.title).toBe(tn.items.tenantMerged.title('Acme', 'Globex'))
    expect(d.title).toContain('Acme')
    expect(d.title).toContain('Globex')
  })
})

describe('the notices of in-app feedback', () => {
  it('tells the readers of the site’s feedback how many came, and leads to the site’s list', () => {
    const one = describeNotification({ ...note('feedback_received', { to: 'site', count: 1 }), ref: 'site' })
    expect(one.title).toBe(tn.items.feedbackReceived.title(true, 1))
    expect(one.to).toBe('/admin/feedback/feedback')
    const many = describeNotification({ ...note('feedback_received', { to: 'site', count: 4 }), ref: 'site' })
    expect(many.title).toBe(tn.items.feedbackReceived.title(true, 4))
    expect(many.title).toContain('4')
    expect(many.title).not.toBe(one.title)
  })

  it('leads the readers of an organization’s feedback to the list in that organization’s console', () => {
    const d = describeNotification({ ...note('feedback_received', { to: 'organisation', count: 2 }), ref: '01TNACME' })
    expect(d.title).toBe(tn.items.feedbackReceived.title(false, 2))
    expect(d.title).not.toBe(tn.items.feedbackReceived.title(true, 2))
    expect(d.to).toBe('/admin/t/01TNACME/feedback/feedback')
  })

  it('counts at least one when the server sends no count', () => {
    expect(describeNotification({ ...note('feedback_received', { to: 'site' }), ref: 'site' }).title).toBe(
      tn.items.feedbackReceived.title(true, 1),
    )
  })

  it('tells the sender their kind of feedback was answered, with the reply as the body, as text', () => {
    const d = describeNotification({
      ...note('feedback_reply', { kind: 'idea', reply: 'Thanks, <b>done</b>.' }),
      ref: 'F1',
    })
    expect(d.title).toBe(tn.items.feedbackReply.title(tn.items.feedbackReply.kinds.idea!))
    expect(d.body).toBe('Thanks, <b>done</b>.')
    expect(d.to).toBe('')
    const other = describeNotification({ ...note('feedback_reply', { kind: 'unheard-of', reply: '' }), ref: 'F1' })
    expect(other.title).toBe(tn.items.feedbackReply.title(tn.items.feedbackReply.fallbackKind))
  })
})

describe('the notice that an administrator viewed the app as the person', () => {
  it('says it plainly once the view started', () => {
    const d = describeNotification(note('viewed_as', { by: 'Ada', reason: 'Ticket 12', until: '2026-11-25T09:00:00Z' }))
    expect(d.title).toBe(tn.items.viewedAs.title('Ada'))
    expect(d.body).toBe(tn.items.viewedAs.body('Ticket 12'))
  })

  it('says the administrator asked, with the reason, while it waits for the person', () => {
    const d = describeNotification(
      note('viewed_as', { by: 'Ada', reason: 'Ticket 12', until: '2026-11-26T08:00:00Z', pending: true }),
    )
    expect(d.title).toBe(tsg.notice.askedTitle('Ada'))
    expect(d.body).toBe(tsg.notice.askedBody('Ticket 12'))
    expect(d.title).not.toBe(tn.items.viewedAs.title('Ada'))
  })
})

describe('the notices of an export made in the background', () => {
  it('say the export of which space is ready, how big and until when, and lead to My exports', () => {
    const d = describeNotification({
      ...note('export_ready', {
        export: 'E1',
        space: 'S1',
        name: 'Notes',
        format: 'md',
        bytes: 18423,
        expires: '2026-12-25T08:00:00Z',
      }),
      ref: 'E1',
    })
    expect(d.title).toBe(tn.items.exportReady.title('Notes'))
    expect(d.title).toContain('Notes')
    expect(d.body).toContain(formatBytes(18423))
    expect(d.body).toContain('25')
    expect(d.to).toBe('/settings/import#my-exports-heading')
  })

  it('say how many attachments are not in it', () => {
    const p = { export: 'E1', space: 'S1', name: 'Notes', format: 'md', bytes: 1, expires: '' }
    const body = describeNotification(note('export_ready', { ...p, missing: 3 })).body
    expect(body).toBe(tn.items.exportReady.body(formatBytes(1), '', 3))
    expect(body).toContain('3')
    expect(describeNotification(note('export_ready', p)).body).toBe(tn.items.exportReady.body(formatBytes(1), '', 0))
  })

  it('say the export could not be made, with the reason as text, and lead to My exports', () => {
    const d = describeNotification({
      ...note('export_failed', { export: 'E1', space: 'S1', name: 'Notes', error: 'the room is <b>full</b>' }),
      ref: 'E1',
    })
    expect(d.title).toBe(tn.items.exportFailed.title('Notes'))
    expect(d.body).toBe('the room is <b>full</b>')
    const known = note('export_failed', { name: 'Notes', error: 'no room', errorCode: 'exports_full' })
    expect(describeNotification(known).body).toBe(tmx.errors.exports_full)
    expect(d.to).toBe('/settings/import#my-exports-heading')
  })

  it('lead one about account data to Profile, ready or failed', () => {
    for (const kind of ['export_ready', 'export_failed'])
      expect(describeNotification(note(kind, { format: 'account', space: '', name: '' })).to).toBe(
        '/settings/profile#account-data-heading',
      )
  })

  it("lead the administration's export to the console, not to the person's exports", () => {
    for (const kind of ['export_ready', 'export_failed'])
      expect(describeNotification(note(kind, { name: 'A, B', admin: true, count: 2 })).to).toBe('/admin/exports')
  })

  it('are told apart from a notice of a kind this client does not know', () => {
    for (const kind of ['export_ready', 'export_failed'])
      expect(describeNotification(note(kind, { name: 'Notes' })).title).not.toBe(tn.items.unknown)
  })
})

describe('the notices of reports', () => {
  const n = tmo.notice

  it('counts the reports received and leads to the console that handles them', () => {
    const site = describeNotification({ ...note('report_received', { to: 'site', count: 3 }), ref: 'site' })
    expect(site.title).toBe(n.received.title(true, 3))
    expect(site.to).toBe('/admin/reports')
    const org = describeNotification({ ...note('report_received', { to: 'organisation', count: 1 }), ref: '01TNACME' })
    expect(org.title).toBe(n.received.title(false, 1))
    expect(org.to).toBe('/admin/t/01TNACME/reports')
  })

  it('tells the reporter only whether anything was done', () => {
    const done = describeNotification(note('report_closed', { title: 'Plans', action: true }))
    expect(done.title).toBe(n.closed.title('Plans'))
    expect(done.body).toBe(n.closed.acted)
    expect(describeNotification(note('report_closed', { title: 'Plans', action: false })).body).toBe(n.closed.none)
  })

  it('tells the person concerned what was done, why, the note, and where to object', () => {
    const d = describeNotification(
      note('moderation_notice', {
        title: 'Plans',
        actions: ['warn', 'clear_profile'],
        category: 'spam',
        note: 'As written.',
        username: 'user-abc',
        contact: 'help@example.test',
      }),
    )
    expect(d.title).toBe(n.acted.title('Plans'))
    expect(d.body).toContain(n.acted.actions.warn)
    expect(d.body).toContain(n.acted.actions.clear_profile)
    expect(d.body).toContain(tmo.categories.spam)
    expect(d.body).toContain('As written.')
    expect(d.body).toContain(n.acted.username('user-abc'))
    expect(d.body).toContain(n.acted.contact('help@example.test'))
    const none = describeNotification(note('moderation_notice', { title: 'P', actions: ['warn'], category: 'spam' }))
    expect(none.body).toContain(n.acted.feedback)
  })

  it('says a decision was withdrawn', () => {
    const d = describeNotification(note('moderation_notice', { title: 'Plans', overturned: true, note: 'Sorry.' }))
    expect(d.title).toBe(n.overturned.title('Plans'))
    expect(d.body).toBe('Sorry.')
  })
})

describe('apps and tokens that somebody else disconnected', () => {
  const of = (payload: Record<string, unknown>) => describeNotification(note('app_disconnected', payload))

  it('says who did it and which apps, and leads to the person’s own list', () => {
    const d = of({ by: 'admin', apps: ['assistant.example.com', '@local'], tokens: 0, blocked: false, tenant: 'Acme' })
    expect(d.title).toBe(tn.items.appDisconnected.admin)
    expect(d.body).toContain('assistant.example.com')
    expect(d.body).toContain(ttp.localApps)
    expect(d.body).toContain('Acme')
    expect(d.body).not.toContain(tn.items.appDisconnected.blocked)
    expect(d.to).toBe(settingsPath('tokens'))
  })

  it('says of an app that may no longer connect, and of tokens', () => {
    expect(of({ by: 'admin', apps: ['assistant.example.com'], tokens: 0, blocked: true }).body).toContain(
      tn.items.appDisconnected.blocked,
    )
    const d = of({ by: 'admin', apps: [], tokens: 2, blocked: false })
    expect(d.title).toBe(tn.items.appDisconnected.admin)
    expect(d.body).toContain(tn.items.appDisconnected.revoked(2))
  })

  it('names the space a manager took the apps out of', () => {
    const d = of({ by: 'space', apps: ['assistant.example.com'], tokens: 0, blocked: false, space: 'Plans' })
    expect(d.title).toBe(tn.items.appDisconnected.space('Plans'))
    expect(d.body).toContain('assistant.example.com')
  })
})

describe('the notices of spaces that have to move', () => {
  const until = '2027-01-29T12:00:00Z'
  const assetsUntil = '2027-02-10T12:00:00Z'
  const due = (over: Record<string, unknown> = {}) =>
    describeNotification(note('storage_due', { stage: 'start', spaces: 4, about: ['notes'], until, ...over }))

  it('name what is to be moved and the day, at each of the five stages', () => {
    const titles = ['start', 'week', 'day', 'overdue', 'extended'].map((stage) => {
      const d = due({ stage })
      expect(d.title, stage).toContain(tn.items.storageDue.what.notes)
      expect(d.body, stage).toContain(longDate(until))
      expect(d.body, stage).not.toMatch(/undefined|!|！/)
      return d.title
    })
    expect(new Set(titles).size).toBe(5)
    expect(due().to).toBe('/settings/storage?part=cloud')
    expect(due({ about: ['assets'] }).title).toContain(tn.items.storageDue.what.assets)
    expect(due({ about: ['notes', 'assets'] }).title).toContain(tn.items.storageDue.what.both)
    expect(due({ stage: 'overdue', about: ['assets'] }).body).toContain(tn.items.storageDue.after.assets)
  })

  it('name both days where they differ', () => {
    const d = due({ stage: 'week', about: ['notes', 'assets'], assetsUntil })
    expect(d.body).toBe(tn.items.storageDue.both(4, longDate(until), longDate(assetsUntil), ''))
  })

  it('speak of what the stage is about, and name the day of what is overdue', () => {
    const t = tn.items.storageDue
    const both = { about: ['assets'], assetsUntil }
    expect(due({ stage: 'week', ...both }).title).toBe(t.title.week(t.what.assets, ''))
    expect(due({ stage: 'week', ...both }).body).toBe(t.both(4, longDate(until), longDate(assetsUntil), ''))
    expect(due({ stage: 'overdue', ...both }).body).toContain(t.passed(4, longDate(assetsUntil), ''))
    expect(due({ stage: 'overdue', ...both }).body).not.toContain(longDate(until))
    expect(due({ stage: 'overdue', about: ['notes', 'assets'] }).body).toContain(t.after.apart)
    const all = due({ stage: 'overdue', about: ['notes', 'assets'], assetsUntil })
    expect(all.body).toContain(t.passedBoth(4, longDate(until), longDate(assetsUntil), ''))
    // Without a day for the notes, only the attachments' is named.
    expect(due({ about: ['assets'], until: undefined, assetsUntil }).body).toBe(
      t.by(4, t.what.assets, longDate(assetsUntil), ''),
    )
    expect(notifyEn.items.storageDue.title.week('notes', 'Globex')).not.toContain('your')
    expect(notifyEn.items.storageMoved.title(1, 0)).toBe('Your space has moved')
  })

  it('speak of the organization to its administrators', () => {
    const d = due({ tenant: 'Globex' })
    expect(d.title).toContain('Globex')
    expect(d.body).toBe(tn.items.storageDue.by(4, tn.items.storageDue.what.notes, longDate(until), 'Globex'))
    expect(d.to).toBe('/admin/storage')
  })

  it('say how the moves ended', () => {
    const d = describeNotification(note('storage_moved', { done: 3, failed: 1 }))
    expect(d.title).toBe(tn.items.storageMoved.title(3, 1))
    expect(d.body).toContain(tn.items.storageMoved.done(3))
    expect(d.body).toContain(tn.items.storageMoved.failed(1))
    expect(tn.items.storageMoved.title(3, 0)).not.toBe(tn.items.storageMoved.title(0, 3))
  })

  // Both languages have the same sentences, whichever the page is in.
  it('are written in Chinese and in English', () => {
    for (const t of [notifyZhCN.items.storageDue, notifyEn.items.storageDue]) {
      for (const stage of ['start', 'week', 'day', 'overdue', 'extended'] as const)
        for (const org of ['', 'Globex']) expect(t.title[stage](t.what.both, org)).toContain(t.what.both)
      for (const s of [t.by(2, t.what.notes, 'D', ''), t.both(2, 'D', 'E', 'Globex'), t.passed(2, 'D', '')])
        expect(s).not.toMatch(/undefined|!|！/)
    }
    expect(notifyZhCN.items.storageDue.by(2, '笔记', 'D', '')).not.toMatch(/远端|跟随/)
  })
})
