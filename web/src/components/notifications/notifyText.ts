import type { NotificationItem } from '@/api/types'
import { appName } from '@/components/thirdParty/words'
import { ACCOUNT_DATA_PATH, CLOUD_STORAGE_PATH, MY_EXPORTS_PATH, settingsPath } from '@/components/settings/sections'
import { formatBytes } from '@/lib/bytes'
import { absoluteTime, longDate, shortDate } from '@/lib/time'
import { adminPath, ALL_SPACES_PATH, spaceUrls } from '@/lib/urls'
import { whenText } from '@/lib/todoTime'
import type { Notice } from '@/lib/shell'
import { exportErrorText } from '@/i18n/myExports'
import { tan } from '@/i18n/announcements'
import { tbl } from '@/i18n/blocking'
import { tn } from '@/i18n/notify'
import { tsg } from '@/i18n/safeguards'
import { tp } from '@/i18n/publish'
import { tmo } from '@/i18n/moderation'
import { pick } from '@/i18n/current'

// The sentence of a notification and where it leads, from the kind and the facts the server stored. A kind this client
// does not know (a newer server) is a plain notice that leads nowhere.

export interface Described {
  title: string
  body: string
  // Where clicking goes ('' for nowhere).
  to: string
}

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback)
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

// The kinds of problem in the order the check page lists them.
const PROBLEM_ORDER = [
  'no_id',
  'duplicate_id',
  'bad_header',
  'type_mismatch',
  'not_in_type',
  'broken_link',
  'broken_anchor',
  'missing_asset',
  'duplicate_title',
  'icon_invalid',
] as const

// Where a notice of an export made in the background leads.
const exportTarget = (p: { admin?: unknown; format?: unknown }): string =>
  p.admin === true ? adminPath('exports') : p.format === 'account' ? ACCOUNT_DATA_PATH : MY_EXPORTS_PATH

// What the notices of the system say of `items`, the newest events that came: each to-do by its name and its space, as a
// phone's reminder does; of the rest how many, or with `details` what the only one is.
const MOST_TODOS = 5
// `unread`: all there are, which names a notice of nothing in `items`.
export function noticesOf(items: NotificationItem[], count: number, unread: number, details: boolean): Notice[] {
  const todos = items.filter((n) => n.kind === 'todo').slice(0, MOST_TODOS)
  const others = items.filter((n) => !todos.includes(n))
  const left = count - todos.length
  const out = todos.map((n): Notice => {
    const gone = n.payload.pageGone === true
    return {
      id: n.id,
      title: str(n.payload.title) || tn.items.unknown,
      body: gone ? '' : str(n.payload.space),
      path: describeNotification(n).to,
    }
  })
  if (left <= 0) return out
  const only = details && left === 1 ? others[0] : undefined
  const d = only && describeNotification(only)
  const id = others[0]?.id ?? `unread-${unread}`
  return [
    ...out,
    { id, title: d?.title ?? tn.browser.count(left), body: d?.body ?? '', path: d?.to || '/notifications' },
  ]
}

export function describeNotification(n: NotificationItem): Described {
  const p = n.payload
  const p2 = tn.items
  switch (n.kind) {
    case 'problems': {
      const counts = (p.counts ?? {}) as Record<string, unknown>
      const what = PROBLEM_ORDER.filter((k) => num(counts[k]) > 0).map((k) => p2.problems.kinds[k](num(counts[k])))
      return {
        title: p2.problems.title(str(p.space), num(p.total)),
        body: p2.problems.body(what.join(p2.problems.join)),
        to: spaceUrls(n.ref).check(),
      }
    }
    case 'invite': {
      const space = str(p.space)
      const by = str(p.by)
      const roles = p2.invite.roles as Record<string, string>
      // In the personal home it asks; it leads into the space once it was accepted.
      if (p.invited === true)
        return {
          title: tbl.invites.noticeTitle(by, space),
          body: tbl.invites.noticeBody((tbl.invites.roles as Record<string, string>)[str(p.role)] ?? str(p.role)),
          to: spaceUrls(n.ref).home(),
        }
      return {
        title: by ? p2.invite.title(by, space) : p2.invite.titleNoName(space),
        body: p2.invite.body(roles[str(p.role)] ?? str(p.role)),
        to: spaceUrls(n.ref).home(),
      }
    }
    case 'sync': {
      const space = str(p.space)
      if (p.event === 'ok')
        return { title: p2.sync.okTitle(space), body: p2.sync.okBody, to: settingsPath('sync', n.ref) }
      const bodies = p2.sync.failedBody as Record<string, string>
      const key = str(p.state) === 'rewritten' ? 'rewritten' : str(p.kind)
      return {
        title: p2.sync.failedTitle(space),
        body: bodies[key] ?? bodies.fallback,
        to: settingsPath('sync', n.ref),
      }
    }
    // Someone proved an address the person held unverified (3.6).
    case 'email_released':
      return { title: p2.emailReleased.title(str(p.email)), body: p2.emailReleased.body, to: settingsPath('profile') }
    // A linked account's tokens could not be renewed: the person connects it again.
    case 'link_reauth':
      return {
        title: p2.linkReauth.title(str(p.name, str(p.provider))),
        body: p2.linkReauth.body(str(p.login)),
        to: settingsPath('connections'),
      }
    // An email domain the person's organization had verified lapsed: its record was missing for 7 days.
    case 'domain_lapsed':
      return {
        title: p2.domainLapsed.title(str(p.domain, n.ref)),
        body: p2.domainLapsed.body(str(p.missingSince) ? absoluteTime(str(p.missingSince)) : ''),
        to: adminPath('settings', 'signin'),
      }
    // One of the organization's emergency accounts entered it by its password and a passkey (3.7): to its other administrators.
    case 'emergency_signin':
      return {
        title: p2.emergencySignin.title(str(p.name, str(p.username))),
        body: p2.emergencySignin.body(str(p.until) ? absoluteTime(str(p.until)) : ''),
        to: adminPath('audit'),
      }
    // The organization's only ready emergency account can no longer be used (3.7): to its other administrators.
    case 'emergency_unready':
      return {
        title: p2.emergencyUnready.title(str(p.name, str(p.username))),
        body: p2.emergencyUnready.body,
        to: adminPath('users'),
      }
    // Under emergency access, single sign-on was turned off or a sign-in provider disabled or deleted (3.7).
    case 'emergency_action':
      return {
        title: p2.emergencyAction.title(str(p.name, str(p.username))),
        body: p2.emergencyAction.body(p2.emergencyAction.what[str(p.action)] ?? str(p.action)),
        to: adminPath('settings', 'signin'),
      }
    // Someone with an address on a verified domain asked to join the organization (3.6 d5): to its administrators.
    case 'join_requested':
      return {
        title: p2.joinRequested.title(str(p.name, str(p.username))),
        body: p2.joinRequested.body(str(p.domain)),
        to: adminPath('settings', 'signin'),
      }
    // The person's request to join was approved, which made this account.
    case 'join_approved':
      return {
        title: p2.joinApproved.title(str(p.tenant)),
        body: p.domain ? p2.joinApproved.byDomain(str(p.domain)) : p2.joinApproved.body(str(p.by)),
        to: '',
      }
    // A usage row came close to a limit (for spaces: has all of them), or went over one: the person's own (scope person) or the organization's
    // total, told to its administrators (scope tenant).
    case 'quota_near':
    case 'quota_over': {
      const quota = str(p.quota)
      const scope = str(p.scope)
      const what = p2.quotaWhat[quota] ?? quota
      const fmt = (v: number) => (quota === 'bytes' ? formatBytes(v) : v.toLocaleString())
      const used = fmt(num(p.used))
      const limit = fmt(num(p.limit))
      const org = str(p.tenant)
      // Too many spaces: where they are, all of them. Too much in them: what takes the room.
      const [own, all] =
        quota === 'spaces'
          ? [ALL_SPACES_PATH, adminPath('spaces')]
          : [CLOUD_STORAGE_PATH, adminPath('storage', 'usage')]
      const to = scope === 'tenant' ? all : own
      if (n.kind === 'quota_near')
        return quota === 'spaces'
          ? { title: p2.quotaNear.spacesTitle(scope), body: p2.quotaNear.spaces(limit, org), to }
          : { title: p2.quotaNear.title(what, scope), body: p2.quotaNear.body(used, limit, org), to }
      return {
        title: p2.quotaOver.title(what, scope),
        body: (quota === 'spaces' ? p2.quotaOver.spaces : p2.quotaOver.body)(used, limit, org),
        to,
      }
    }
    // An administrator viewed the app as the person (made only once the owner decides the person is told).
    case 'viewed_as':
      // Asked first (the person's answer is still wanted, or was given): the request, not a view that happened.
      if (p.pending === true)
        return { title: tsg.notice.askedTitle(str(p.by)), body: tsg.notice.askedBody(str(p.reason)), to: '' }
      return { title: p2.viewedAs.title(str(p.by)), body: p2.viewedAs.body(str(p.reason)), to: '' }
    // An administrator took over or transferred a space the person owned.
    case 'space_taken_over':
    case 'space_transferred': {
      const title = n.kind === 'space_taken_over' ? p2.takeover.takenTitle : p2.takeover.transferredTitle
      return {
        title: title(str(p.by), str(p.space)),
        body: p2.takeover.body(str(p.reason)),
        to: spaceUrls(n.ref).home(),
      }
    }
    // The server's copy of a space lost its repository and was fetched again from the remote.
    case 'space_refetched': {
      const files = num(p.files)
      return {
        title: p2.refetched.title(str(p.space)),
        // What could not be kept is said too: it stays in a folder on the server and is in neither place.
        body:
          (files > 0 ? p2.refetched.kept(files) : num(p.unkept) > 0 ? p2.refetched.lost : p2.refetched.nothing) +
          (num(p.unkept) > 0 ? p2.refetched.unkept(num(p.unkept)) : ''),
        to: spaceUrls(n.ref).home(),
      }
    }
    // The daily automatic cleanup of a space removed files no page refers to; they can be put back for 30 days.
    case 'attachments_auto_removed':
      return {
        title: p2.autoRemoved.title(str(p.space)),
        body: p2.autoRemoved.body(num(p.count), formatBytes(num(p.bytes))),
        to: n.ref ? spaceUrls(n.ref).check() : '',
      }
    // An administrator took the space's public pages down (the reason is theirs, as written), or a push to GitHub Pages
    // kept failing (part B): both lead to the space's publishing settings.
    case 'publishing_taken_down':
      return {
        title: tp.notify.takenDown.title(str(p.space)),
        body: tp.notify.takenDown.body(str(p.reason)),
        to: n.ref ? settingsPath('publishing', n.ref) : '',
      }
    case 'publishing_failed':
      return {
        title: tp.notify.failed.title(str(p.space)),
        body: tp.notify.failed.body(str(p.target), str(p.error)),
        to: n.ref ? settingsPath('publishing', n.ref) : '',
      }
    case 'publishing_withheld': {
      const words = Array.isArray(p.words) ? p.words.filter((w) => typeof w === 'string') : []
      return {
        title: tp.notify.withheld.title(str(p.title), Math.max(0, num(p.count) - 1)),
        body: tp.notify.withheld.body(words.join(tp.notify.withheld.join)),
        to: n.ref ? settingsPath('publishing', n.ref) : '',
      }
    }
    // The files of a deleted space could not be removed from GitHub: for the site's administrators.
    case 'pages_left_on_github':
      return {
        title: tp.notify.leftOnGithub.title(str(p.repository), str(p.branch)),
        body: tp.notify.leftOnGithub.body(str(p.error)),
        to: '',
      }
    // Spaces that have to be moved to a repository of one's own by a day: to each owner, or to the enabled administrators
    // of an organization. `about` and `spaces` are of this stage; `until` is the notes' day, `assetsUntil` the
    // attachments', each absent without one.
    case 'storage_due': {
      const t = p2.storageDue
      const stages = t.title as Record<string, (what: string, org: string) => string>
      const stage = Object.hasOwn(stages, str(p.stage)) ? str(p.stage) : 'start'
      const about = Array.isArray(p.about) ? p.about : []
      const part =
        about.includes('assets') && about.includes('notes') ? 'both' : about.includes('assets') ? 'assets' : 'notes'
      const what = t.what[part]
      const org = str(p.tenant)
      const count = num(p.spaces)
      const notes = longDate(str(p.until))
      const assets = longDate(str(p.assetsUntil))
      const differ = !!notes && !!assets && notes !== assets
      // The day of what this stage is about, where one is enough.
      const day = part === 'assets' ? assets || notes : notes || assets
      const gap = pick({ 'en-US': ' ', 'zh-CN': '', 'zh-TW': '' })
      // What has passed is what the stage is about; the other day may still be to come.
      const body =
        stage === 'overdue'
          ? (part === 'both' && differ ? t.passedBoth(count, notes, assets, org) : t.passed(count, day, org)) +
            gap +
            t.after[part === 'both' ? 'apart' : part]
          : differ
            ? t.both(count, notes, assets, org)
            : stage === 'extended'
              ? t.newDay(count, what, day, org)
              : t.by(count, what, day, org)
      return {
        title: stages[stage](what, org),
        body,
        to: org ? adminPath('storage') : CLOUD_STORAGE_PATH,
      }
    }
    // The last of the spaces the person was moving to their own repositories has ended.
    case 'storage_moved': {
      const done = num(p.done)
      const failed = num(p.failed)
      return {
        title: p2.storageMoved.title(done, failed),
        body: [done > 0 ? p2.storageMoved.done(done) : '', failed > 0 ? p2.storageMoved.failed(failed) : '']
          .filter(Boolean)
          .join(pick({ 'en-US': ' ', 'zh-CN': '', 'zh-TW': '' })),
        to: CLOUD_STORAGE_PATH,
      }
    }
    // A space moved to another organization (or to the personal homes); whoever lost their place can no longer open it.
    case 'space_moved_tenant': {
      const removed = p.removed === true
      return {
        title: p2.spaceMoved.title(str(p.space), str(p.from), str(p.to), removed),
        body: '',
        to: removed || !n.ref ? '' : spaceUrls(n.ref).home(),
      }
    }
    // The organization the person was in was merged into another.
    case 'tenant_merged':
      return { title: p2.tenantMerged.title(str(p.from), str(p.to)), body: '', to: '' }
    // New feedback for the administrators who read it: `count` is how many came in the hour the notification stands for;
    // `ref` is the organization's id, or `site`.
    case 'feedback_received': {
      const site = str(p.to) === 'site'
      return {
        title: p2.feedbackReceived.title(site, Math.max(1, num(p.count))),
        body: '',
        to: site ? adminPath('feedback', 'feedback') : adminPath('feedback', 'feedback', n.ref),
      }
    }
    // An administrator closed the person's feedback with a reply.
    case 'feedback_reply': {
      const kinds = p2.feedbackReply.kinds
      return {
        title: p2.feedbackReply.title(kinds[str(p.kind)] ?? p2.feedbackReply.fallbackKind),
        body: str(p.reply),
        to: '',
      }
    }
    // An export made in the background is ready to download, or could not be made: both lead to the person's My exports,
    // one about account data to that part of Profile, and the administration's to the console's Exports.
    case 'export_ready':
      return {
        title: p.format === 'account' ? p2.accountDataReady.title : p2.exportReady.title(str(p.name)),
        body: p2.exportReady.body(
          formatBytes(num(p.bytes)),
          str(p.expires) ? shortDate(new Date(str(p.expires))) : '',
          num(p.missing),
        ),
        to: exportTarget(p),
      }
    case 'export_failed':
      return {
        title: p.format === 'account' ? p2.accountDataFailed.title : p2.exportFailed.title(str(p.name)),
        body: exportErrorText(str(p.error), str(p.errorCode)),
        to: exportTarget(p),
      }
    // Reports for the administrators who handle them: `count` is how many opened in the hour the notification stands for.
    case 'report_received':
      return {
        title: tmo.notice.received.title(str(p.to) === 'site', Math.max(1, num(p.count))),
        body: '',
        // `ref` is the organization's id, or `site`.
        to: adminPath('reports', undefined, n.ref === 'site' ? null : n.ref),
      }
    // A report the person sent was closed: whether anything was done, never what or to whom.
    case 'report_closed': {
      const c = tmo.notice.closed
      return { title: c.title(str(p.title)), body: p.action === true ? c.acted : c.none, to: '' }
    }
    // An administrator took action on something of the person's, or withdrew the decision. The note is theirs, as written.
    case 'moderation_notice': {
      const a = tmo.notice.acted
      const note = str(p.note)
      if (p.overturned === true) return { title: tmo.notice.overturned.title(str(p.title)), body: note, to: '' }
      const names = a.actions as Record<string, string>
      const what = (Array.isArray(p.actions) ? p.actions : []).map((x) => names[str(x)] ?? '').filter(Boolean)
      const category = (tmo.categories as Record<string, string>)[str(p.category)] ?? tmo.categories.other
      return {
        title: a.title(str(p.title)),
        body: [
          a.body(what.join(a.join), category),
          note,
          str(p.username) ? a.username(str(p.username)) : '',
          str(p.contact) ? a.contact(str(p.contact)) : a.feedback,
        ]
          .filter(Boolean)
          .join(' '),
        to: '',
      }
    }
    // An announcement of the site's administrators: its title is their own text.
    case 'announcement':
      return { title: str(p.title) || tn.filters.announcement, body: p.test === true ? tan.bar.onlyYou : '', to: '' }
    // Someone else changed the person's name, username or address: the fields, never the values.
    case 'account_changed': {
      const names = p2.accountChanged.fields as Record<string, string>
      const fields = (Array.isArray(p.fields) ? p.fields : []).map((f) => names[str(f)] ?? str(f)).filter(Boolean)
      return {
        title: p2.accountChanged.title(str(p.by)),
        body: p2.accountChanged.body(fields.join(p2.accountChanged.join)),
        to: settingsPath('profile'),
      }
    }
    // An administrator gave the person a temporary password.
    case 'password_set':
      return { title: p2.passwordSet.title(str(p.by)), body: p2.passwordSet.body, to: settingsPath('profile') }
    // Apple had ended the person's only way in, and their sign-in canceled the deletion that followed.
    // An administrator ended apps or tokens of the person's, or a manager took a space out of their apps
    // (docs/api.md, "Third-party apps and tokens").
    case 'app_disconnected': {
      const c = p2.appDisconnected
      const apps = (Array.isArray(p.apps) ? p.apps : []).map((a) => appName(str(a))).filter(Boolean)
      return {
        // Only a manager's removal names a space.
        title: str(p.space) ? c.space(str(p.space)) : c.admin,
        body: [
          apps.length ? c.names(apps.join(tn.items.problems.join)) : '',
          num(p.tokens) ? c.revoked(num(p.tokens)) : '',
          p.blocked === true ? c.blocked : '',
          str(p.tenant) ? c.organization(str(p.tenant)) : '',
        ]
          .filter(Boolean)
          .join(' '),
        to: settingsPath('tokens'),
      }
    }
    case 'account_deletion_canceled':
      return { title: p2.deletionCanceled.title, body: p2.deletionCanceled.body, to: settingsPath('security') }
    // Somebody shared a page with the person by name, or invited an address of theirs: then it names no title, and leads
    // to where the invitation is accepted.
    case 'page_shared': {
      const by = str(p.by, str(p.byUsername))
      const [space = '', page = ''] = n.ref.split('/')
      const to = space && page ? spaceUrls(space).page(page) : ''
      return p.invited === true
        ? { title: p2.pageShared.invited(by), body: p2.pageShared.accept, to }
        : {
            title: p2.pageShared.title(by, str(p.title) || p2.pageShared.untitled),
            body: p2.pageShared.body(p.access === 'edit'),
            to,
          }
    }
    // An administrator asked for the removal of the offline copy of a space on one of the person's devices.
    case 'offline_copy_removal':
      return {
        title: p2.offlineCopyRemoval.title(str(p.name)),
        body: p2.offlineCopyRemoval.body(str(p.device), num(p.unsent) > 0),
        to: n.ref ? spaceUrls(n.ref).home() : '',
      }
    case 'mention':
      return { title: p2.mention.title, body: p2.mention.body, to: n.ref ? spaceUrls(n.ref).home() : '' }
    // A reminder fired: the to-do's own words (or its page's title), where it is and when it was for. It leads to the page,
    // or to the list when there is no page or the page was deleted.
    case 'todo': {
      const space = str(p.space)
      const at = Date.parse(str(p.at))
      const when = Number.isNaN(at) ? '' : whenText(at)
      const gone = p.pageGone === true
      return {
        title: p2.todo.title(str(p.title)),
        body: gone ? p2.todo.pageGone : p.late === true ? p2.todo.late : p2.todo.body(space, when),
        to: n.ref && str(p.page) && !gone ? spaceUrls(n.ref).page(str(p.page)) : '/todos',
      }
    }
    default:
      return { title: p2.unknown, body: '', to: '' }
  }
}
