import type { SharingMessages } from '../sharingTypes.ts'

// The same words in the middle of a sentence; a name they start with is left as it is.
const lowerFirst = (s: string) => s.replace(/^(Everyone|Members)/, (w) => w.toLowerCase())

export const sharingEn: SharingMessages = {
  // The button and the dialog of a page or a space.
  share: 'Share',
  shareTitle: (title) => `Share “${title}”`,
  copyLink: 'Copy link',
  linkCopied: 'Link copied',
  copyFailed: 'The link could not be copied. Try again.',
  close: 'Close',
  loadFailed: 'The access could not be loaded.',
  retry: 'Try again',

  // What everyone in the organization may do in a space: the control, in the dialog, the members and a new space.
  access: 'Organization access',
  none: 'Members of the space only',
  read: (org) => `Everyone in ${org} can read`,
  edit: (org) => `Everyone in ${org} can edit`,
  canRead: 'Can read',
  canEdit: 'Can edit',
  // `now` is what counts in place of the choice kept: one of the three lines above.
  limitedBySite: (now) => `In effect now: ${lowerFirst(now)}. Limited by the site’s administrator.`,
  limitedByOrganization: (now) => `In effect now: ${lowerFirst(now)}. Limited by the organization’s administrator.`,
  // In the dialog of a page: the access is that of the whole space.
  spaceAccess: (space) => `Organization access to the space “${space}”`,
  allPages: 'Applies to all pages of the space.',
  // A choice that cannot be picked, as the settings are.
  notAllowedBySite: 'Not allowed by the site’s administrator.',
  notAllowedByOrganization: 'Not allowed by the organization’s administrator.',
  forced: 'Set by the administrator for every space.',
  // The layer's own note, after the line that names it.
  note: (text) => `Note: ${text}`,
  readOnly: 'You can see who has access. People who manage the members of this space can change it.',
  narrowOnly:
    'You are not a member of this space, so you can only reduce its access. To widen it, take the space over first.',
  // The same, under a choice that would widen it.
  narrowOnlyShort: 'Take the space over first.',
  personalSpace: 'A personal space is yours alone and cannot be opened to an organization.',
  noOrganization: 'This space belongs to no organization, so it cannot be opened to one.',

  // Before the access becomes wider (a second step of the dialog), and after a change.
  openTitle: (space, org) => `Open “${space}” to ${org}?`,
  openText: (org) =>
    `Everyone in ${org} can read all its pages, attachments, and history, including pages added later.`,
  open: 'Open',
  editTitle: (space, org) => `Let everyone in ${org} edit “${space}”?`,
  editText: (org) => `Everyone in ${org} can read, change, move, and delete all its pages.`,
  allow: 'Allow',
  back: 'Back',
  cancel: 'Cancel',
  saved: 'Organization access changed',
  closed: 'Only members can access the space now',
  saveFailed: 'The organization access could not be changed',

  // The line about the space in the dialog; `n` is null where the members are not all counted (groups).
  // `open`: the organization has access too, so the members are named as an addition to it.
  members: (page, n, open) => {
    const who =
      n === null ? 'Members of this space' : n === 1 ? 'The 1 member of this space' : `The ${n} members of this space`
    if (open) return `${who} also ${n === 1 ? 'has' : 'have'} access, by their role.`
    if (page) return `${who} can open this page.`
    return n === null ? 'This space has members and groups.' : `This space has ${n} ${n === 1 ? 'member' : 'members'}.`
  },
  manageMembers: 'Manage members',
  link: 'Link',
  // Over the pages of a space the person is no member of.
  notMember: 'You are not a member of this space.',
  // Where the organization's name is not known (a view as a person).
  readNameless: 'Everyone in the organization can read',
  editNameless: 'Everyone in the organization can edit',

  // "All spaces": the tabs, and the list of the spaces that are open.
  mine: 'My spaces',
  openTab: 'Open to the organization',
  searchOpen: 'Search spaces open to the organization',
  openLoadFailed: 'The spaces open to the organization could not be loaded.',
  showMore: 'Show more',
  moreLoadFailed: 'More spaces could not be loaded.',
  noneOpen: (org) => `No space is open to everyone in ${org}.`,
  noMatch: 'No spaces match.',
  listed: 'In my spaces',
  add: 'Add to my spaces',
  addNamed: (space) => `Add “${space}” to my spaces`,
  remove: 'Remove from my spaces',
  removeNamed: (space) => `Remove “${space}” from my spaces`,
  added: (space) => `“${space}” added to my spaces`,
  removed: (space) => `“${space}” removed from my spaces`,
  addFailed: 'The space could not be added to your spaces',
  removeFailed: 'The space could not be removed from your spaces',
  openTo: (org) => `Open to ${org}`,

  // The console: the card of the three settings, and the questions before one of them opens something.
  card: 'Sharing',
  cardNote: 'How far spaces may be opened to their organization, and what a new space starts with.',
  forceTitle: (org) => `Open every space of ${org}?`,
  forceTitleSite: 'Open every space of every organization?',
  forceEditTitle: (org) => `Let everyone in ${org} edit every space?`,
  forceEditTitleSite: 'Let everyone in each organization edit every space of it?',
  forceText: (access, org) =>
    `Everyone in ${org ?? 'each organization'} can ${access === 'edit' ? 'read, change, move, and delete' : 'read'} all pages of every space${org ? '' : ' of it'}, including existing spaces and ones with few members. Personal spaces do not open.`,
  force: 'Open all',
  forceEdit: 'Allow',
  loosenTitle: 'Loosen this limit?',
  loosenText: 'Sharing that was chosen before and is not in effect now takes effect again.',
  loosen: 'Loosen',
  // Moving a space to another organization ends its access.
  moveEnds: (org) => `The space will no longer be open to ${org}.`,

  // The access went away while a page was open.
  lost: 'You no longer have access to this page.',
  copyText: 'Copy my text',
  textCopied: 'Text copied',
}
