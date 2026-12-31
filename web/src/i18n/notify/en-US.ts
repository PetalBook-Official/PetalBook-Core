import type { NotifyMessages } from '../notifyTypes.ts'

export const notifyEn: NotifyMessages = {
  bell: {
    label: 'Activity',
    unread: (n: number) => (n >= 100 ? 'Activity, more than 99 unread' : `Activity, ${n} unread`),
    count: (n: number) => (n >= 100 ? '99+' : String(n)),
  },
  title: 'Activity',
  markAll: 'Mark all as read',
  viewAll: 'See all activity →',
  empty: 'No new activity',
  emptyHelp: 'You will hear about it here when a space has problems, someone adds you to a space, or a sync breaks.',
  emptyUnread: 'Nothing unread',
  emptyKind: 'No activity of this kind yet',
  loadFailed: 'Could not read the activity.',
  retry: 'Try again',
  more: 'Show earlier',
  loading: 'Loading…',
  filterLabel: 'Filter by type',
  filters: {
    all: 'All',
    unread: 'Unread',
    problems: 'Problems',
    invite: 'Invitations',
    mention: 'Mentions',
    sync: 'Sync',
    todo: 'Reminders',
    space_taken_over: 'Space takeovers',
    space_transferred: 'Space transfers',
    space_refetched: 'Spaces fetched again',
    account_changed: 'Account changes',
    password_set: 'Password',
    email_released: 'Email address',
    viewed_as: 'Viewed as you',
    link_reauth: 'Linked accounts',
    domain_lapsed: 'Email domains',
    join_requested: 'Requests to join',
    emergency_signin: 'Emergency access',
    emergency_unready: 'Emergency account not ready',
    emergency_action: 'Emergency access changes',
    quota_near: 'Near a limit',
    quota_over: 'Over a limit',
    attachments_auto_removed: 'Attachments cleaned up',
    publishing_taken_down: 'Public pages taken down',
    publishing_failed: 'Publishing failed',
    publishing_withheld: 'Public pages not shown',
    pages_left_on_github: 'Pages left on GitHub',
    space_moved_tenant: 'Space moved to another organization',
    tenant_merged: 'Organization merged',
    feedback_received: 'New feedback',
    feedback_reply: 'Reply to your feedback',
    export_ready: 'Export ready',
    export_failed: 'Export failed',
    report_received: 'New report',
    report_closed: 'Your report was reviewed',
    moderation_notice: 'Decision by an administrator',
    announcement: 'Announcements',
    join_approved: 'Joined',
    page_shared: 'Shared pages',
    offline_copy_removal: 'Offline copy removal',
    account_deletion_canceled: 'Account deletion canceled',
    app_disconnected: 'Apps disconnected',
    storage_due: 'Deadlines to move',
    storage_moved: 'Moves finished',
  },
  unreadMark: 'Unread',
  moreProblems: (n: number) => (n === 1 ? 'And 1 more space has problems.' : `And ${n} more spaces have problems.`),
  ongoing: 'Still open',
  markRead: 'Mark as read',
  historyHelp: 'Earlier updates are here. Read ones are kept for 30 days, and every one for six months at most.',
  items: {
    unknown: 'New notification',
    problems: {
      title: (space: string, n: number) => (n === 1 ? `“${space}” has 1 problem` : `“${space}” has ${n} problems`),
      body: (what: string) => `${what}. Open it to fix.`,
      kinds: {
        no_id: (n: number) => (n === 1 ? '1 file has no id' : `${n} files have no id`),
        duplicate_id: (n: number) => (n === 1 ? '1 page shares its id' : `${n} pages share an id`),
        bad_header: (n: number) => (n === 1 ? '1 page has a broken header' : `${n} pages have a broken header`),
        type_mismatch: (n: number) => (n === 1 ? '1 field does not fit its type' : `${n} fields do not fit their type`),
        not_in_type: (n: number) => (n === 1 ? '1 field is not in the type' : `${n} fields are not in the type`),
        broken_link: (n: number) => (n === 1 ? '1 link is broken' : `${n} links are broken`),
        broken_anchor: (n: number) =>
          n === 1 ? '1 link to a heading is broken' : `${n} links to a heading are broken`,
        missing_asset: (n: number) => (n === 1 ? '1 attachment is missing' : `${n} attachments are missing`),
        duplicate_title: (n: number) => (n === 1 ? '1 title is repeated' : `${n} titles are repeated`),
        icon_invalid: () => 'the space icon image cannot be shown',
      },
      join: ', ',
    },
    invite: {
      title: (by: string, space: string) => `${by} added you to “${space}”`,
      titleNoName: (space: string) => `Added to the space “${space}”`,
      body: (role: string) => `You are ${role} there. Open it to go in.`,
      roles: { owner: 'an owner', editor: 'an editor', viewer: 'a viewer' },
    },
    sync: {
      failedTitle: (space: string) => `The sync of “${space}” has a problem`,
      okTitle: (space: string) => `The sync of “${space}” works again`,
      okBody: 'The connection is back, and the changes that piled up will be pushed.',
      failedBody: {
        auth: 'The remote does not accept the current authorization: connect again.',
        hostkey: "The remote server's host key changed: it needs you to confirm.",
        clone: 'The remote repository cannot be opened: check the address and the permissions.',
        rewritten: "The remote's history was rewritten: you decide whether to accept it or keep yours.",
        connection_expired: 'The GitHub authorization ran out: connect again.',
        connection_missing: 'The connection the sync used is gone: choose another one.',
        fallback: 'An error occurred while reaching the remote. Open it for details.',
      },
    },
    mention: { title: 'You were mentioned in a page', body: 'Open it to view.' },
    pageShared: {
      title: (by, title) => `${by} shared “${title}” with you`,
      invited: (by) => `${by} shared a page with you`,
      body: (edit) => (edit ? 'You can read and edit the page.' : 'You can read the page.'),
      accept: 'Open it to accept the invitation.',
      untitled: 'Untitled page',
    },
    offlineCopyRemoval: {
      title: (space) =>
        space ? `The offline copy of “${space}” is to be removed` : 'An offline copy is to be removed',
      body: (device, unsent) =>
        `An administrator of the organization requested this. ${device ? `The copy on “${device}”` : 'The copy'} is deleted when that device next connects.${unsent ? ' Changes on it that have not been sent will be lost.' : ''}`,
    },
    todo: {
      title: (title: string) => `Reminder: ${title}`,
      body: (space: string, when: string) => (space ? `${space} · ${when}` : when),
      late: 'Sent late because the server was unavailable.',
      pageGone: 'This page was deleted.',
    },
    accountChanged: {
      title: (by: string) => (by ? `${by} changed your account` : 'Account details changed'),
      body: (fields: string) => `What changed: ${fields}. Open your profile to see it.`,
      fields: { name: 'name', username: 'username', email: 'email address', emailVerified: 'email verification' },
      join: ', ',
    },
    passwordSet: {
      title: (by: string) => (by ? `${by} set a temporary password for you` : 'Temporary password set'),
      body: 'You were signed out everywhere. Sign in with it, then choose a password of your own.',
    },
    appDisconnected: {
      admin: 'An administrator disconnected your apps or tokens',
      space: (space: string) => `Third-party apps can no longer use “${space}”`,
      organization: (name: string) => `Organization: ${name}.`,
      names: (apps: string) => `${apps}.`,
      revoked: (n: number) => (n === 1 ? '1 API token was revoked.' : `${n} API tokens were revoked.`),
      blocked: 'They cannot be connected again.',
    },
    deletionCanceled: {
      title: 'Account deletion canceled',
      body: 'It was scheduled after Sign in with Apple was ended, and canceled when you signed in. Add another way to sign in to keep access to your account.',
    },
    emailReleased: {
      title: (email: string) => `Email address “${email}” moved to another account`,
      body: 'It was not verified here, and another account has verified it. Set a new address in your profile.',
    },
    linkReauth: {
      title: (name: string) => `The ${name} account needs to be connected again`,
      body: (login: string) =>
        login
          ? `${login} could not be renewed: the access was revoked or has ended. Spaces that sync through it wait until you connect again.`
          : 'The access was revoked or has ended. Spaces that sync through it wait until you connect again.',
    },
    domainLapsed: {
      title: (domain: string) => `${domain} is no longer verified`,
      body: (since: string) =>
        since
          ? `Its DNS record has been missing since ${since}, so the claim lapsed. Publish the record again with a new code and check it.`
          : 'Its DNS record went missing for 7 days, so the claim lapsed. Publish the record again with a new code and check it.',
    },
    emergencySignin: {
      title: (name: string) => `${name} entered with an emergency account`,
      body: (until: string) =>
        `Single sign-on was bypassed: the entry reaches the organization's administration only, until ${until}. Review its members and settings if this was not agreed.`,
    },
    emergencyUnready: {
      title: (name: string) => `${name} is no longer a usable emergency account`,
      body: 'They were the only emergency account that could be used, and the organization requires single sign-on: if the identity provider fails, nobody can get in. Name another emergency account, or ask them to add a passkey again.',
    },
    emergencyAction: {
      title: (name: string) => `${name} changed sign-in with emergency access`,
      body: (what: string) =>
        `${what}. Emergency access is limited to one hour and to administration only while single sign-on is required; this ends that limit. Review the sign-in settings if this was not agreed.`,
      what: {
        sso_only_off: 'Single sign-on only was turned off',
        provider_disabled: 'A sign-in provider was disabled',
        provider_deleted: 'A sign-in provider was deleted',
        sign_in_off: 'A change left single sign-on unable to sign anyone in',
      } as Record<string, string>,
    },
    quotaNear: {
      title: (what, scope) =>
        scope === 'tenant' ? `The organization's ${what} is nearly full` : `Your ${what} is nearly full`,
      body: (used, limit, org) =>
        `${org ? `${org}: ` : ''}${used} used of ${limit}. Over the limit, the spaces that count toward it become read only.`,
      spacesTitle: (scope) =>
        scope === 'tenant'
          ? 'The organization has reached its limit of spaces'
          : 'You have reached your limit of spaces',
      spaces: (limit, org) => `${org ? `${org}: ` : ''}${limit} spaces. To make a new one, delete one first.`,
    },
    quotaOver: {
      title: (what, scope) =>
        scope === 'tenant' ? `The organization's ${what} is over its limit` : `Your ${what} is over its limit`,
      body: (used, limit, org) =>
        `${org ? `${org}: ` : ''}${used} used, over ${limit}. The spaces that count toward it are read only now: you can read and delete, not save or add.`,
      spaces: (used, limit, org) => `${org ? `${org}: ` : ''}${used} spaces, over ${limit}: no new space can be made.`,
    },
    autoRemoved: {
      title: (space: string) => `Attachments cleaned up in ${space}`,
      body: (count: number, bytes: string) =>
        `${count === 1 ? '1 file' : `${count} files`} (${bytes}) that no page refers to ${count === 1 ? 'was' : 'were'} removed. You can put ${count === 1 ? 'it' : 'them'} back for 30 days.`,
    },
    storageDue: {
      what: { notes: 'notes', assets: 'attachments', both: 'notes and attachments' },
      title: {
        start: (what: string, org: string) =>
          org ? `${org}: move its ${what} to repositories` : `Move your ${what} to your own repositories`,
        week: (what: string, org: string) =>
          `${org ? `${org}: ` : ''}7 days left to move ${org ? 'its' : 'your'} ${what}`,
        day: (what: string, org: string) =>
          `${org ? `${org}: ` : ''}1 day left to move ${org ? 'its' : 'your'} ${what}`,
        overdue: (what: string, org: string) =>
          `${org ? `${org}: ` : ''}The day to move ${org ? 'its' : 'your'} ${what} has passed`,
        extended: (what: string, org: string) =>
          org ? `${org}: longer to move its ${what}` : `You have longer to move your ${what}`,
      },
      by: (n: number, what: string, date: string, org: string) =>
        `${org ? 'The organization' : 'You'} must move the ${what} of ${n} ${n === 1 ? 'space' : 'spaces'} to ${org ? 'its' : 'your own'} repositories by ${date}.`,
      newDay: (n: number, what: string, date: string, org: string) =>
        `The new day is ${date}. The ${what} of ${n} ${n === 1 ? 'space' : 'spaces'} must be moved to ${org ? 'the organization’s' : 'your own'} repositories.`,
      both: (n: number, notes: string, assets: string, org: string) =>
        `${n} ${n === 1 ? 'space' : 'spaces'} must be moved to ${org ? 'the organization’s' : 'your own'} repositories: notes by ${notes}, attachments by ${assets}.`,
      passed: (n: number, date: string, org: string) =>
        `The day, ${date}, has passed for ${n} ${n === 1 ? 'space' : 'spaces'}${org ? ' of the organization' : ''}.`,
      passedBoth: (n: number, notes: string, assets: string, org: string) =>
        `The days have passed for ${n} ${n === 1 ? 'space' : 'spaces'}${org ? ' of the organization' : ''}: notes on ${notes}, attachments on ${assets}.`,
      after: {
        notes: 'These spaces are now read only until they are moved. Nothing is deleted.',
        assets:
          'Attachments cannot be added or replaced in these spaces until they are moved; they can be removed. Nothing is deleted.',
        apart:
          'A space is read only once its notes are late. Once its attachments are late, none can be added or replaced; they can be removed. Nothing is deleted.',
      },
    },
    storageMoved: {
      title: (done: number, failed: number) =>
        failed === 0
          ? done === 1
            ? 'Your space has moved'
            : 'Your spaces have moved'
          : done === 0
            ? 'The move failed'
            : 'The move ended with failures',
      done: (n: number) => `${n} ${n === 1 ? 'space is' : 'spaces are'} now in your own repositories.`,
      failed: (n: number) => `${n} ${n === 1 ? 'space' : 'spaces'} could not be moved. You can try again.`,
    },
    quotaWhat: { spaces: 'spaces', bytes: 'disk', pages: 'pages' } as Record<string, string>,
    joinRequested: {
      title: (name: string) => `${name} asks to join`,
      body: (domain: string) =>
        `They signed up with an address on ${domain}. Approve or deny the request in the organization's sign-in settings.`,
    },
    joinApproved: {
      title: (tenant: string) => `Joined the organization ${tenant}`,
      body: (by: string) => (by ? `${by} approved your request to join.` : 'Your request to join was approved.'),
      byDomain: (domain: string) => `Your verified address on ${domain} joined you to it.`,
    },
    viewedAs: {
      title: (by: string) => (by ? `${by} viewed the app as you` : 'An administrator viewed the app as you'),
      body: (reason: string) =>
        reason ? `Read only: nothing was changed. Reason: ${reason}` : 'Read only: nothing was changed.',
    },
    takeover: {
      takenTitle: (by: string, space: string) => `${by} took over “${space}”`,
      transferredTitle: (by: string, space: string) => `${by} transferred “${space}”`,
      body: (reason: string) =>
        reason ? `You are an editor of it now. Reason: ${reason}` : 'You are an editor of it now.',
    },
    refetched: {
      title: (space: string) => `“${space}” was fetched again from its remote repository`,
      nothing:
        'Its repository on the server had been lost. The space is back as the remote has it, and nothing was left to set aside.',
      lost: 'Its repository on the server had been lost. The space is back as the remote has it.',
      unkept: (n: number) =>
        ` ${n} ${n === 1 ? 'entry' : 'entries'} of what was left could not be read and ${n === 1 ? 'stays' : 'stay'} in a folder on the server. Ask an administrator to look at ${n === 1 ? 'it' : 'them'}.`,
      kept: (files: number) =>
        `Its repository on the server had been lost. The space is back as the remote has it. ${files} ${files === 1 ? 'file' : 'files'} found in what was left are kept on the server only, were not pushed, and are not in the space. Ask an administrator to look at them.`,
    },
    spaceMoved: {
      title: (space: string, from: string, to: string, removed: boolean) =>
        removed
          ? `“${space}” was moved from ${from} to ${to}; you no longer have access`
          : `“${space}” was moved from ${from} to ${to}`,
    },
    tenantMerged: {
      title: (from: string, to: string) => `${from} was merged into ${to}`,
    },
    feedbackReceived: {
      title: (site: boolean, n: number) =>
        n === 1
          ? site
            ? 'New feedback for the server’s administrators'
            : 'New feedback for your organization'
          : site
            ? `${n} new feedback items for the server’s administrators`
            : `${n} new feedback items for your organization`,
    },
    exportReady: {
      title: (name: string) => `The export of “${name}” is ready`,
      body: (size: string, until: string, missing: number) =>
        (until ? `${size}. Kept until ${until}.` : `${size}.`) +
        (missing === 0
          ? ''
          : missing === 1
            ? ' 1 attachment could not be included.'
            : ` ${missing} attachments could not be included.`),
    },
    exportFailed: {
      title: (name: string) => `The export of “${name}” could not be generated`,
    },
    accountDataReady: {
      title: 'Account data is ready',
    },
    accountDataFailed: {
      title: 'Account data could not be generated',
    },
    feedbackReply: {
      title: (kind: string) => `Your ${kind} was answered`,
      kinds: { problem: 'problem report', idea: 'idea', question: 'question' } as Record<string, string>,
      fallbackKind: 'feedback',
    },
  },
  app: {
    heading: 'System notifications',
  },
  // Notices to a closed app or browser (docs/api.md, "Push").
  push: {
    device: 'This device',
    heading: 'Notifications when closed',
    enable: 'Turn on',
    disable: 'Turn off',
    on: 'On',
    off: 'Off',
    denied: 'Blocked by the browser. Allow it in the site settings next to the address bar.',
    refused: 'Off in system settings',
    notOffered: 'This server only notifies while open',
    homeScreen: 'Available after adding to the Home Screen',
    unavailable: 'This device cannot receive notifications while PetalBook is closed. Reminders still appear.',
    settings: 'Open system settings',
    failed: 'Could not turn on notifications',
    saveFailed: 'Could not save the notification settings',
    gone: 'This notification no longer exists or is not available to you',
    groupsHeading: 'What to notify about',
    groupsHelp:
      'Applies to every device you are signed in on. To-do reminders off: your phones do not remind you either.',
    groups: {
      shares: 'Shares, invitations and mentions',
      reminders: 'To-do reminders',
      account: 'Account and security',
      announcements: 'Urgent announcements',
      results: 'Other notifications',
    },
    details: 'Show details',
    detailsHelp:
      'Details are who and what. They are encrypted, so Apple and Google cannot read them. Whether they show on a locked screen depends on your device. A to-do always shows its name and space.',
  },
  browser: {
    heading: 'Browser notifications',
    onWhileOpen: 'On, while open',
    unsupported: 'This browser does not support web notifications.',
    insecure: 'Web notifications only work on https or localhost.',
    count: (n: number) => (n === 1 ? '1 new notification' : `${n} new notifications`),
  },
}
