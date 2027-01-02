import type { SharingMessages } from '../sharingTypes.ts'

// The same words in the middle of a sentence; a name they start with is left as it is.
const lowerFirst = (s: string) => s.replace(/^(Everyone|Members)/, (w) => w.toLowerCase())

export const sharingEn: SharingMessages = {
  // The button and the dialog of a page or a space.
  share: 'Share…',
  shareTitle: (title) => `Share “${title}”`,
  copyLink: 'Copy link',
  linkCopied: 'Link copied',
  copyFailed: 'The link could not be copied. Try again.',
  loadFailed: 'The access could not be loaded.',
  retry: 'Try again',

  // The people with a role, as a list in the dialog.
  people: 'People with access',
  peopleLoadFailed: 'The members could not be loaded.',
  addPeople: 'Add people by name or username',
  addTitle: (space) => `Add people to “${space}”`,
  showAll: (n) => `Show all ${n}`,
  // Above the list, once it is long.
  searchPeople: 'Search by name, email, username, or group',
  noPeopleMatch: 'No matching people or groups.',
  // The members of a space as one row, in the dialog of a page.
  spaceMembers: (space) => `Members of the space “${space}”`,
  byRole: 'By their role',
  countByRole: (n) => (n === 1 ? '1 person, by their role' : `${n} people, by their role`),
  roleOf: (name) => `Role of ${name}`,
  removeRow: 'Remove…',
  removeStill: (name, org) => `The role of ${name} in the space will be removed. Everyone in ${org} can still open it.`,
  removeInGroup: (name) => `The role of ${name} will be removed, but they can still open the space through a group.`,
  // In place of the name of the organization, where it is not known.
  theOrganization: 'the organization',
  done: 'Done',

  // General access: who may open a space beside those people, and what they may do. In the dialog, the members and a
  // new space.
  general: 'General access',
  who: 'Who has access',
  whoMembers: 'Members of the space only',
  whoMembersAbout: 'Only people and groups with a role in the space can access it.',
  whoOrganization: (org) => `Everyone in ${org}`,
  whoOrganizationAbout: 'They can open it by its address, or find it under “Open to the organization”.',
  what: 'What they can do',
  canReadAbout: 'Read all pages, attachments, and history.',
  canEditAbout: 'Also add, change, move, and delete pages.',
  // The step of the space's link: what each level gives, and who and what in one sentence.
  canReadLinkAbout: 'Read all pages and attachments.',
  canEditLinkAbout: 'Also add, change, move, and delete pages, and see their history.',
  linkRead: 'Anyone signed in with the link can read',
  linkEdit: 'Anyone signed in with the link can edit',
  read: (org) => `Everyone in ${org} can read`,
  edit: (org) => `Everyone in ${org} can edit`,
  canRead: 'Can read',
  canEdit: 'Can edit',
  // `now` is what counts in place of the choice kept: one of these sentences.
  limitedBySite: (now) => `In effect now: ${lowerFirst(now)}. Limited by the site’s administrator.`,
  limitedByOrganization: (now) => `In effect now: ${lowerFirst(now)}. Limited by the organization’s administrator.`,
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
  linkTitle: 'Share the whole space?',
  linkText: (space) =>
    `Anyone signed in with the link can read all pages and attachments of “${space}”, including pages added later. Any account on this server is enough. The link can be passed on.`,
  linkEditText: (space) =>
    `Anyone signed in with the link can read, change, move, and delete all pages of “${space}”, including pages added later, and see their attachments and history. Any account on this server is enough. The link can be passed on.`,
  // The question before somebody who opened the link of the space is blocked.
  blockText: 'They will not be able to open this space by any link of it. Access they have as a member stays.',
  openedNote: 'People who manage the sharing of this space can see that you opened it.',
  back: 'Back',
  cancel: 'Cancel',
  saved: 'General access changed',
  closed: 'Only members can access the space now',
  saveFailed: 'The general access could not be changed',

  manageMembers: 'Manage members',
  // Over the pages of a space the person is no member of.
  notMember: 'You are not a member of this space.',
  // Where the organization's name is not known (a view as a person).
  readNameless: 'Everyone in the organization can read',
  editNameless: 'Everyone in the organization can edit',
  // Over the pages of a space the person has by its link.
  byLinkRead: 'You can read by link',
  byLinkEdit: 'You can edit by link',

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
  cardNote: 'How far pages and spaces may be shared, and what a new space starts with.',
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
