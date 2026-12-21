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
    loadFailed: 'Could not read your usage',
    used: (used, limit) => `${used} / ${limit}`,
    of: (used) => `${used} used`,
    barLabel: (what, used, limit) => `${what}: ${used}, limit ${limit}`,
    createRefused: (limit) =>
      `You are at the limit of ${limit} spaces and cannot make another. Delete one you do not use, or ask an administrator to raise it.`,
    overHelp:
      'Over the disk or page limit, the spaces that count toward it become read only: you can read and delete but not save or add. You and the administrators are told.',
    assets: (n) => `of which attachments ${n}`,
    spacesHelp: 'At the limit you cannot make another space.',
    notices: {
      title: 'Notices',
      person: (what, used, limit) =>
        `Your ${what} is ${used}, over your limit of ${limit}. The spaces that count toward it are read only now: delete a space you do not need, or tell an administrator.`,
      tenant: (what, used, limit) =>
        `Your organization's ${what} is ${used}, over its total of ${limit}. The organization's spaces are now read-only; its administrators can see this.`,
    },
  },
  readOnly: {
    title: (quota, scope) =>
      `This space is read only: ${scope === 'tenant' ? 'your organization is' : 'the person it counts for (its first owner) is'} over the ${quota === 'bytes' ? 'disk' : 'page'} limit`,
    body: (used, limit) =>
      `${used} used of ${limit}. You can read, and delete pages, folders and tags, but nothing can be saved or added. A draft you were typing is kept.`,
    ways: 'What you can do',
    free: (quota) =>
      quota === 'bytes'
        ? 'Delete a space you no longer need: its disk is given back at once. Deleting pages does not lower the disk (their history is kept); the numbers of attachments and pages follow the next measurement.'
        : 'Delete pages or a space you no longer need: the pages are counted again at the next measurement (within hours).',
    own: 'Move the space, or its attachments, to your own storage: what is kept there is not counted.',
    ownLink: 'Sync settings',
    ask: 'Ask an administrator to raise the limit.',
    draftKept: 'This space is read only: what you wrote is kept as a draft and cannot be saved as a version.',
    draft: 'Read only: kept as a draft',
    draftTitle: 'The space is over a limit: what you write is still kept as a draft, but cannot be saved as a version.',
    refused: 'Read only: kept as a draft, not saved as a version',
  },
  admin: {
    title: 'Usage',
    help: 'How much each person and each organization uses. The figures come from the background measurement; viewing them does not scan any files.',
    loadFailed: 'Could not read the usage',
    tenants: 'Organizations',
    people: 'People',
    peopleHelp: 'Largest disk first. "Edit limits" next to a person changes their own limits.',
    tenantFilter: 'Organization',
    allTenants: 'All organizations',
    overOnly: 'Only those over a limit',
    nearOnly: 'Over or near a limit',
    noneNear: 'Nobody is over or near a limit.',
    empty: 'Nobody here yet.',
    noneOver: 'Nobody is over a limit.',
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
    title: "This person's own limits",
    help: "Leave a field empty to use the organization's and the site's settings; a value applies to this person only. Only a site administrator can set a value above the organization's. 0 spaces means no limit.",
    spaces: 'Spaces',
    bytes: 'Disk (bytes)',
    bytesGb: 'Disk (GB)',
    pages: 'Pages',
    spacesHelp:
      "The most spaces this person may own. Leave empty to use the organization's and the site's settings; 0 means no limit.",
    bytesHelp:
      "The most disk space this person may use. Leave empty to use the organization's and the site's settings.",
    pagesHelp: "The most pages this person may have. Leave empty to use the organization's and the site's settings.",
    follow: "Use the organization's and the site's settings",
    save: 'Save limits',
    saving: 'Saving…',
    saved: 'Saved',
    invalid: 'Enter a whole number, or leave it empty',
    forbidden: 'Only a site administrator can give a person a limit above what their organization allows.',
    locked: 'The layer above locks this: it cannot be changed here.',
    restricted: 'Above what the layer above allows.',
    failed: 'Could not save',
  },
  tenant: {
    usageTitle: 'Usage',
    usageHelp: 'Total usage of everyone in the organization.',
    over: (list) => `Over: ${list}`,
  },
  export: {
    title: 'Export the usage',
    help: 'One row for each day and kind of use: people, spaces, disk, pinned disk, API and MCP requests, mail and outgoing calls. Days are in UTC, at most 366 of them. The totals are set once an hour; the counts, once a minute.',
    from: 'From',
    to: 'To',
    format: 'Format',
    csv: 'CSV',
    jsonl: 'JSON Lines',
    download: 'Download',
    badRange: 'Choose days from the first to the last, at most 366 in all.',
  },
  invite: {
    prefilled: 'An administrator filled in the fields below for you. You can change them.',
    email: (address) => `Account address: ${address} (not verified yet)`,
  },
}
