import type { UsageMessages } from '../usageTypes.ts'

export const usageEn: UsageMessages = {
  quotas: { spaces: 'spaces', bytes: 'disk', pages: 'pages', people: 'people' },
  noLimit: 'No limit',
  neverMeasured: 'Not measured yet',
  measuredAt: (when) => `Last measured ${when}`,
  measuredHelp:
    'Disk and pages are measured by the server in the background, one space at a time, so they can lag a little; the number of spaces is live.',
  account: {
    title: 'Usage',
    help: 'The spaces you own, the disk and the pages they take, and your limits. A space counts for its first owner; members, editors and viewers count nothing.',
    loadFailed: 'Could not load your usage',
    used: (used, limit) => `${used} / ${limit}`,
    of: (used) => `${used} used`,
    barLabel: (what, used, limit) => `${what}: ${used}, limit ${limit}`,
    createRefused: (limit) =>
      `You are at the limit of ${limit} spaces and cannot create another. Delete one you do not use, or ask an administrator to raise it.`,
    overHelp:
      'Over the disk or page limit, the spaces that count toward it become read only: you can read and delete but not save or add. You and the administrators are notified.',
    assets: (n) => `of which attachments ${n}`,
    spacesHelp: 'At the limit you cannot create another space.',
    notices: {
      title: 'Notices',
      person: (what, used, limit) =>
        `Your ${what} is ${used}, over your limit of ${limit}. The spaces that count toward it are read only now: delete a space you do not need, or contact an administrator.`,
      tenant: (what, used, limit) =>
        `Your organization's ${what} is ${used}, over its total of ${limit}. The organization's spaces are now read-only; its administrators can see this.`,
    },
  },
  readOnly: {
    title: (quota, scope) =>
      `This space is read only: ${scope === 'tenant' ? 'your organization is' : 'the user it counts for (its first owner) is'} over the ${quota === 'bytes' ? 'disk' : 'page'} limit`,
    body: (used, limit) =>
      `${used} used of ${limit}. You can read, and delete pages, folders and tags, but nothing can be saved or added. A draft you were editing is kept.`,
    ways: 'What you can do',
    free: (quota) =>
      quota === 'bytes'
        ? 'Delete a space you no longer need: its disk is given back at once. Deleting pages does not lower the disk (their history is kept); the numbers of attachments and pages follow the next measurement.'
        : 'Delete pages or a space you no longer need: the pages are counted again at the next measurement (within hours).',
    own: 'Move the space, or its attachments, to your own storage: what is kept there is not counted.',
    ownLink: 'Sync settings',
    ask: 'Ask an administrator to raise the limit.',
    draftKept: 'This space is read only: your changes are kept as a draft and cannot be saved as a version.',
    draft: 'Read only: kept as a draft',
    draftTitle: 'The space is over a limit: your changes are still kept as a draft, but cannot be saved as a version.',
    refused: 'Read only: kept as a draft, not saved as a version',
  },
  admin: {
    title: 'Usage',
    help: 'How much each user and each organization uses. The figures come from the background measurement; viewing them does not scan any files.',
    loadFailed: 'Could not load the usage',
    tenants: 'Organizations',
    people: 'Users',
    peopleHelp: 'Largest disk first. "Edit limits" next to a user changes their own limits.',
    tenantFilter: 'Organization',
    allTenants: 'All organizations',
    overOnly: 'Only those over a limit',
    nearOnly: 'Over or near a limit',
    noneNear: 'No user is over or near a limit.',
    empty: 'No users yet.',
    noneOver: 'No user is over a limit.',
    more: 'Show more',
    loading: 'Loading…',
    over: 'Over',
    overFor: (what) => `Over: ${what}`,
    spaces: (n) => `${n} ${n === 1 ? 'space' : 'spaces'}`,
    pages: (n) => `${n} ${n === 1 ? 'page' : 'pages'}`,
    limit: (v) => `limit ${v}`,
    tenantTotals: 'Totals',
    tenantPeople: (n) => `${n} ${n === 1 ? 'person' : 'people'}`,
    tenantLine: (spaces, bytes, pages) =>
      `${spaces} ${spaces === 1 ? 'space' : 'spaces'} · ${bytes} · ${pages} ${pages === 1 ? 'page' : 'pages'}`,
    editLimits: 'Edit limits',
    editLimitsFor: (name) => `Edit the limits of ${name}`,
  },
  own: {
    title: "This user's own limits",
    help: "Leave a field empty to use the organization's and the site's settings; a value applies to this user only. Only a site administrator can set a value above the organization's. 0 spaces means no limit.",
    spaces: 'Spaces',
    bytes: 'Disk (bytes)',
    bytesGb: 'Disk (GB)',
    pages: 'Pages',
    spacesHelp:
      "The most spaces this user may own. Leave empty to use the organization's and the site's settings; 0 means no limit.",
    bytesHelp: "The most disk space this user may use. Leave empty to use the organization's and the site's settings.",
    pagesHelp: "The most pages this user may have. Leave empty to use the organization's and the site's settings.",
    fileMb: 'One file (MB)',
    fileHelp:
      "The largest single file this user may upload or save, at most 256 MB. Leave empty to use the organization's and the site's settings.",
    follow: "Use the organization's and the site's settings",
    save: 'Save limits',
    saving: 'Saving…',
    saved: 'Saved',
    invalid: 'Enter a number within the range, or leave it empty',
    forbidden: 'Only a site administrator can give a user a limit above what their organization allows.',
    locked: 'This is locked by a higher level and cannot be changed here.',
    restricted: 'Above what the higher level allows.',
    failed: 'Could not save',
  },
  tenant: {
    usageTitle: 'Usage',
    usageHelp: 'Total usage of all users in the organization.',
    over: (list) => `Over: ${list}`,
  },
  export: {
    title: 'Export the usage',
    help: 'One row for each day and kind of use: people, spaces, disk, pinned disk, API and MCP requests, mail and outgoing calls. Days are in UTC, at most 366 of them. Totals are updated once an hour; counts are written once a minute.',
    from: 'From',
    to: 'To',
    format: 'Format',
    csv: 'CSV',
    jsonl: 'JSON Lines',
    download: 'Download',
    badRange: 'Choose a range of at most 366 days.',
  },
  invite: {
    prefilled: 'An administrator filled in the fields below for you. You can change them.',
    email: (address) => `Account email: ${address} (not verified yet)`,
  },
}
