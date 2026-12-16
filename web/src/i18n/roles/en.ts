import type { RolesMessages } from '../rolesTypes.ts'

export const rolesEn: RolesMessages = {
  nav: 'Roles',
  help: "Manage the organisation's built-in and custom roles.",
  loadFailed: 'Could not load the roles',
  offHelp: 'This organisation does not have custom roles turned on.',
  intro:
    'Roles determine what a member can do in the organisation. The built-in roles meet the needs of most organisations; to grant only part of the administrative permissions (for example, managing members only), create a custom role.',
  tabsLabel: 'Role types',
  tabs: { org: 'Organisation roles', space: 'Space roles' },
  tabHelp: {
    tenant:
      'Organisation roles determine what a member can do across the whole organisation, such as managing members, groups and spaces. A role can be granted to a member or a group; it only adds permissions and never removes them.',
    space:
      'Space roles are chosen when a member or a group is added to a space, alongside Owner, Editor and Viewer. They determine only what the member can do in that space.',
  },
  builtInHeading: 'Built-in roles',
  builtInHelp: 'Built-in roles are defined by the system and cannot be changed.',
  builtInDesc: {
    tenant: {
      admin: 'Can manage everything in the organisation, including members, groups, spaces, settings and roles.',
      member: "Can use the organisation's spaces and create new ones; no administrative permissions.",
      viewer: 'Read-only access; no permission to create or manage.',
    },
    space: {
      owner: 'Can edit pages, manage members and manage the space itself.',
      editor: 'Can view and edit pages and folders.',
      viewer: 'Can view the content of the space only.',
    },
  },
  builtInPermissions: 'Permissions included',
  builtInNothing: 'This role includes no additional organisation permissions.',
  customHeading: 'Custom roles',
  noneExample: {
    tenant:
      'No custom roles yet. For example, a "Member administrator" role can be created that grants only the permissions to invite and remove members.',
    space:
      'No custom roles yet. For example, a "Member administrator" role can be created that allows a member to view a space and manage its members, but not to edit pages.',
  },
  create: 'New role',
  open: 'Open',
  edit: 'Edit',
  delete: 'Delete',
  more: 'More actions',
  keysCount: (n: number) => (n === 1 ? '1 permission' : `${n} permissions`),
  heldBy: (people: number, groups: number) =>
    `${people} ${people === 1 ? 'person' : 'people'} · ${groups} ${groups === 1 ? 'group' : 'groups'}`,
  spaceHolders: (people: number, groups: number, spaces: number) =>
    `${people} ${people === 1 ? 'person' : 'people'} · ${groups} ${groups === 1 ? 'group' : 'groups'} · ${spaces} ${spaces === 1 ? 'space' : 'spaces'}`,
  readOnlyNote:
    'The current account can view roles. Creating, changing, deleting and granting roles is limited to administrators.',
  limit: (n: number) => `At most ${n} custom roles of each type.`,

  editor: {
    createTitle: 'New organisation role',
    createSpaceTitle: 'New space role',
    editTitle: 'Edit role',
    viewTitle: 'Role',
    name: 'Name',
    nameHelp: (max: number) => `1 to ${max} characters, unique ignoring case.`,
    description: 'Description',
    descriptionHelp: (max: number) => `Up to ${max} characters; may be empty.`,
    nameRequired: 'Enter a role name',
    nameTooLong: (max: number) => `The name is at most ${max} characters`,
    descriptionTooLong: (max: number) => `The description is at most ${max} characters`,
    keys: 'Permissions',
    keysHelp:
      'Select the permissions this role includes. A role may be created without permissions and completed later.',
    spaceKeysHelp: 'Reading is always included.',
    always: 'Always on',
    needs: (feature: string) => `Needs ${feature}, which this organisation does not have.`,
    selected: (n: number, total: number) => `${n} of ${total} selected`,
    save: 'Save',
    saving: 'Saving…',
    create: 'Create',
    creating: 'Creating…',
    cancel: 'Cancel',
    close: 'Close',
    tabRole: 'Role',
    tabHolders: (n: number) => `Holders (${n})`,
    deleteHelp: 'Deleting the role takes it away from everyone who holds it. It cannot be undone.',
    deleteRole: 'Delete role',
    created: (name: string) => `Made "${name}"`,
    saved: 'Saved',
    startTitle: 'How to start',
    startHelp:
      'A template can be chosen as a starting point; the name and permissions can still be changed before the role is created.',
    areas: {
      people: 'Members',
      groups: 'Groups',
      spaces: 'Spaces',
      data: 'Data and usage',
      audit: 'Audit',
      security: 'Sign-in and security',
      settings: 'Settings and integrations',
      other: 'Other',
    },
  },

  errors: {
    failed: 'That did not work. Try again.',
    outranked:
      'That would give more than you hold yourself, or change someone who holds more than you do, so it is not allowed.',
    takeover: 'Only a member of the space can change the roles that manage it. Take the space over first.',
    spaceRoleInUse:
      'Spaces already use this role, so it cannot be given the management of a space. Make a new role for that.',
    notFound: 'That role is not there. It may have just been deleted.',
    featureOff: 'This organisation does not have custom roles turned on.',
  },

  holders: {
    title: 'Holders',
    help: 'The people and groups that hold this role directly. Everyone in a group holds it too.',
    people: 'People',
    groups: 'Groups',
    add: 'Add',
    addTitle: (name: string) => `Give "${name}" to…`,
    addHelp: "Search the organisation's members or groups and tick the ones to add.",
    searchPeople: 'Search members',
    searchGroups: 'Search groups',
    noPeople: 'Nobody holds this role directly.',
    noGroups: 'No group holds this role.',
    remove: 'Take back',
    removed: (who: string) => `Took it back from "${who}"`,
    added: (n: number) => `Added ${n}`,
    suspended: 'Suspended',
    shown: (n: number) => `Only the first ${n} are listed`,
    loadFailed: 'Could not load the holders',
    inSpace: (space: string) => `in "${space}"`,
    addSelected: (n: number) => `Add ${n}`,
    adding: 'Adding…',
    typeToSearch: 'Type a name to search.',
    noResult: 'Nothing found.',
    alreadyHolds: 'Holds it',
  },

  del: {
    title: (name: string) => `Delete the role "${name}"?`,
    help: (people: number, groups: number) =>
      people + groups === 0
        ? 'Nobody holds this role. It cannot be undone.'
        : `${people} ${people === 1 ? 'person' : 'people'} and ${groups} ${groups === 1 ? 'group' : 'groups'} hold this role and lose what it gives. It cannot be undone.`,
    spaceHelp: (people: number, groups: number, spaces: number) =>
      `${people} ${people === 1 ? 'member' : 'members'} and ${groups} ${groups === 1 ? 'group' : 'groups'} hold this role in ${spaces} ${spaces === 1 ? 'space' : 'spaces'}. Choose the role they get instead before deleting it.`,
    replaceLabel: 'Role they get instead',
    replaceViewer: 'Viewer',
    replaceEditor: 'Editor',
    replaceHelp: 'They move to this built-in role in the same step as the deletion.',
    confirm: 'Delete',
    deleting: 'Deleting…',
    cancel: 'Cancel',
    deleted: (name: string) => `Deleted "${name}"`,
  },

  subject: {
    title: 'Roles',
    personHelp: (name: string) =>
      `The organisation roles ${name} holds directly. Roles from a group are shown as such and managed in the group.`,
    groupHelp: 'The organisation roles this group holds. Everyone in the group holds them.',
    none: 'No custom roles.',
    add: 'Add a role',
    addTitle: (name: string) => `Add a role to "${name}"`,
    pick: 'Choose a role',
    noneLeft: 'There is no role left to add.',
    remove: 'Take back',
    removed: (role: string) => `Took back "${role}"`,
    added: (role: string) => `Added "${role}"`,
    loadFailed: 'Could not load the roles',
    limit: (n: number) => `A person holds at most ${n} roles directly.`,
    openFor: (name: string) => `Roles of ${name}`,
    manage: 'Roles',
    close: 'Close',
    cancel: 'Cancel',
    confirm: 'Add',
    adding: 'Adding…',
    viaGroup: (groups: string) => `Through ${groups}`,
  },

  space: {
    custom: 'Custom',
    roleOf: (name: string) => `Role of ${name}`,
    builtInGroup: 'Built-in roles',
    customGroup: "The organisation's space roles",
    notAssignable: 'This role holds permissions you do not hold in this space',
    outranked:
      'That would give permissions you do not hold in this space, or change a member who holds more than you do, so it is not allowed.',
    takeover: 'Only a member of the space can change the roles that manage it. Take the space over first.',
    unknown: 'Custom role',
  },

  templates: {
    blank: { name: 'Blank role', description: 'No preset permissions; an administrator selects them.' },
    memberAdmin: { name: 'Member administrator', description: 'Invite, manage and remove members, and manage groups.' },
    contentAdmin: {
      name: 'Content administrator',
      description: 'Create and manage spaces, and handle the recycle bin.',
    },
    auditor: {
      name: 'Auditor',
      description: 'Read only: view members, groups, spaces, usage and the audit log.',
    },
    spaceMembers: {
      name: 'Member administrator',
      description: 'Can view the space and manage its members, but not edit pages.',
    },
    spaceEditorMembers: {
      name: 'Editor and member administrator',
      description: 'Can edit pages and manage the members of the space.',
    },
    spaceManager: {
      name: 'Space administrator',
      description: 'Can edit pages, manage members and manage the settings of the space.',
    },
  },

  perm: {
    read: 'Read',
    write: 'Edit',
    members: 'Manage members',
    manage: 'Manage the space',
  },
  permHelp: {
    read: 'See pages, history, attachments and search',
    write: 'Create, change, move and delete pages and folders',
    members: 'Add, change and remove the members of the space',
    manage: 'Rename the space; its inbox, remote, sync, types and templates',
  },

  keyLabel: {
    'tenant.settings.read': 'View organisation settings',
    'tenant.settings.write': 'Change organisation settings',
    'tenant.users.read': 'View members',
    'tenant.users.manage': 'Manage member accounts',
    'tenant.users.delete': 'Delete members',
    'tenant.invites.manage': 'Manage invitations',
    'tenant.groups.read': 'View groups',
    'tenant.groups.manage': 'Manage groups',
    'tenant.spaces.create': 'Create spaces',
    'tenant.spaces.read': 'View the list of spaces',
    'tenant.spaces.manage': 'Manage spaces',
    'tenant.spaces.takeover': 'Take over spaces',
    'tenant.spaces.delete': 'Delete spaces',
    'tenant.data.view': 'View space content, read only',
    'tenant.users.viewAs': 'View as a member sees it',
    'tenant.data.export': 'Export space data',
    'tenant.storage.read': 'View storage usage',
    'tenant.recycle.read': 'View the recycle bin',
    'tenant.recycle.restore': 'Restore recycle bin items',
    'tenant.bulk.run': 'Run bulk actions',
    'tenant.usage.read': 'View organisation usage',
    'tenant.feedback.read': 'Handle feedback',
    'tenant.audit.read': 'View the audit log',
    'tenant.tokens.read': 'View API tokens',
    'tenant.tokens.revoke': 'Revoke API tokens',
    'tenant.permissions.read': 'View the permission list',
    'tenant.github.manage': 'Manage the GitHub integration',
    'tenant.storage.manage': 'Manage the storage target',
    'tenant.daily.manage': 'Manage daily text interfaces',
    'tenant.captcha.manage': 'Manage the captcha provider',
    'tenant.roles.manage': 'Manage roles',
    'tenant.signin.manage': 'Manage single sign-on',
    'tenant.mail.manage': 'Manage the mail server',
    'tenant.domains.manage': 'Manage email domains',
  },

  keyText: {
    'tenant.settings.read': 'Read the organisation and its settings',
    'tenant.settings.write': 'Change the organisation and its settings',
    'tenant.users.read': 'List people and read their accounts, memberships, sessions, identities and passkeys',
    'tenant.users.manage':
      "Change people's accounts, end their sessions, remove identities and passkeys, send password resets",
    'tenant.users.delete': 'Delete people',
    'tenant.invites.manage': 'Create, list and withdraw invitations',
    'tenant.groups.read': 'List groups, their members and their spaces',
    'tenant.groups.manage': 'Create, change and delete groups and their members',
    'tenant.spaces.create': 'Create spaces',
    'tenant.spaces.read': "List the organisation's spaces",
    'tenant.spaces.manage':
      'Manage a space without being its member: its settings and members, but not its owners or its remote; measure, disable and enable it',
    'tenant.spaces.takeover': 'Take over a space (become its owner) or transfer it; audited, and its owners are told',
    'tenant.spaces.delete': 'Delete spaces',
    'tenant.data.view': 'Open an audited, read-only view of a space',
    'tenant.users.viewAs':
      "View the app as a person sees it: read only, for an hour, audited; never personal spaces, drafts or the person's account",
    'tenant.data.export': 'Export spaces and download the exports',
    'tenant.storage.read': 'Read the storage used by the organisation and its people',
    'tenant.recycle.read': 'List the recycle bin',
    'tenant.recycle.restore': 'Restore an item of the recycle bin',
    'tenant.bulk.run': 'Confirm and run bulk actions, and follow their jobs',
    'tenant.usage.read': 'Read the usage of the organisation',
    'tenant.feedback.read': 'Read the feedback sent to the organisation, close it and answer it',
    'tenant.audit.read': 'Read the audit log',
    'tenant.tokens.read': "List people's API tokens and app authorizations",
    'tenant.tokens.revoke': "Revoke people's API tokens and app authorizations",
    'tenant.permissions.read': 'List the permission keys',
    'tenant.github.manage':
      "Install the site's GitHub App on the organisation's GitHub account, and see, change or disconnect its installations",
    'tenant.storage.manage':
      "See, set, check and remove the organisation's storage target: the GitHub organisation its spaces' repositories are made in",
    'tenant.daily.manage': "See, switch on, write, try and remove the organisation's own daily text interfaces",
    'tenant.captcha.manage': "See, set, try and remove the organisation's own captcha provider and its keys",
    // Only the built-in administrator holds these four; the built-in role's list shows them.
    'tenant.roles.manage':
      "Make, change, delete and give the organisation's roles and the roles of its spaces; held by the built-in administrator only",
    'tenant.signin.manage':
      "Add, change, test and remove the organisation's own single sign-on providers, and route its verified domains to them; held by the built-in administrator only",
    'tenant.mail.manage':
      "See, change and remove the organisation's own mail server, and send a test message through it; held by the built-in administrator only",
    'tenant.domains.manage':
      "Claim the organisation's email domains, verify them by DNS, keep others from making organisations on them, and remove them; held by the built-in administrator only",
  },
}
