import type { RolesMessages } from '../rolesTypes.ts'

export const rolesEn: RolesMessages = {
  nav: 'Roles',
  help: "Manage the organization's built-in and custom roles.",
  loadFailed: 'Could not load the roles',
  offHelp: 'This organization does not have custom roles turned on.',
  intro:
    'Roles determine what a member can do in the organization. The built-in roles meet the needs of most organizations; to grant only part of the administrative permissions (for example, managing members only), create a custom role.',
  tabsLabel: 'Role types',
  tabs: { org: 'Organization roles', space: 'Space roles' },
  tabHelp: {
    tenant:
      'Organization roles determine what a member can do across the whole organization, such as managing members, groups and spaces. A role can be granted to a member or a group; it only adds permissions and never removes them.',
    space:
      'Space roles are chosen when a member or a group is added to a space, alongside Owner, Editor and Viewer. They determine only what the member can do in that space.',
  },
  builtInHeading: 'Built-in roles',
  builtInHelp: 'Built-in roles are defined by the system and cannot be changed.',
  builtInDesc: {
    tenant: {
      admin: 'Holds all organization permissions: can manage members, groups, spaces, settings and roles.',
      member: 'Can access the spaces they belong to and create new spaces; no administrative permissions.',
      viewer: 'Can only view the content of the spaces they belong to; no permission to create or manage.',
    },
    space: {
      owner: 'Can edit pages, manage members and manage the space itself.',
      editor: 'Can view and edit pages and folders.',
      viewer: 'Can view the content of the space only.',
    },
  },
  builtInPermissions: 'Permissions included',
  builtInNothing: 'This role includes no additional organization permissions.',
  customHeading: 'Custom roles',
  noneExample: {
    tenant:
      'No custom roles yet. For example, a "Member administrator" role can be created that grants only the permissions to invite and remove members.',
    space:
      'No custom roles yet. For example, a "Member administrator" role can be created that allows a member to view a space and manage its members, but not to edit pages.',
  },
  create: 'New role',
  open: 'Open',
  edit: 'Edit…',
  delete: 'Delete…',
  more: 'More actions',
  keysCount: (n: number) => (n === 1 ? '1 permission' : `${n} permissions`),
  heldBy: (people: number, groups: number) =>
    `${people} ${people === 1 ? 'member' : 'members'} · ${groups} ${groups === 1 ? 'group' : 'groups'}`,
  spaceHolders: (people: number, groups: number, spaces: number) =>
    `${people} ${people === 1 ? 'member' : 'members'} · ${groups} ${groups === 1 ? 'group' : 'groups'} · ${spaces} ${spaces === 1 ? 'space' : 'spaces'}`,
  readOnlyNote:
    'The current account can view roles. Creating, changing, deleting and granting roles is limited to administrators.',
  limit: (n: number) => `At most ${n} custom roles of each type.`,

  editor: {
    discardEdits: { title: 'Discard what was entered for this role?', text: 'It has not been saved.' },
    createTitle: 'New organization role',
    createSpaceTitle: 'New space role',
    editTitle: 'Edit role',
    viewTitle: 'Role',
    name: 'Name',
    nameHelp: (max: number) => `1 to ${max} characters, unique ignoring case.`,
    description: 'Description',
    descriptionHelp: (max: number) => `Up to ${max} characters; may be left empty.`,
    nameRequired: 'Enter a role name',
    nameTooLong: (max: number) => `The name is at most ${max} characters`,
    descriptionTooLong: (max: number) => `The description is at most ${max} characters`,
    keys: 'Permissions',
    keysHelp:
      'Select the permissions this role includes. A role may be created without permissions and completed later.',
    spaceKeysHelp: 'Reading is always included.',
    always: 'Always included',
    needs: (feature: string) => `Needs ${feature}, which this organization does not have.`,
    selected: (n: number, total: number) => `${n} of ${total} selected`,
    save: 'Save',
    saving: 'Saving…',
    create: 'Create',
    creating: 'Creating…',
    cancel: 'Cancel',
    close: 'Close',
    tabRole: 'Role',
    tabHolders: (n: number) => `Holders (${n})`,
    deleteHelp:
      'Deleting the role removes its permissions from every member and group it has been granted to. This cannot be undone.',
    deleteRole: 'Delete role',
    created: (name: string) => `Role "${name}" created.`,
    saved: 'The role has been saved.',
    replaceAsk: 'The selected template will replace the name, description and permissions already entered. Continue?',
    replace: 'Replace',
    keep: 'Keep what was entered',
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
    failed: {
      save: 'The role could not be saved. Try again.',
      delete: 'The role could not be deleted. Try again.',
      grant: 'The role could not be granted. Try again.',
      revoke: 'The role could not be revoked. Try again.',
      addRole: 'The role could not be added. Try again.',
    },
    outranked:
      'The current account is not permitted to perform this action: it cannot grant permissions beyond its own, or change a member who holds more permissions than it does.',
    takeover: 'Only a member of the space can change the roles that manage it. Take over the space first.',
    spaceRoleInUse:
      'Spaces already use this role, so it cannot be granted the management of a space. Create a new role instead.',
    notFound: 'This role no longer exists.',
    featureOff: 'This organization does not have custom roles turned on.',
  },

  holders: {
    title: 'Holders',
    menu: 'Holders…',
    help: 'The members and groups this role has been granted to directly. Every member of a group holds it as well.',
    people: 'Members',
    groups: 'Groups',
    add: 'Add',
    addTitle: (name: string) => `Grant "${name}" to…`,
    addHelp: "Search the organization's members or groups and select those to add.",
    searchPeople: 'Search members',
    searchGroups: 'Search groups',
    noPeople: 'No member has been granted this role directly.',
    noGroups: 'No group has been granted this role.',
    remove: 'Revoke',
    removed: (who: string) => `Revoked from "${who}"`,
    added: (n: number) => `Added ${n}`,
    suspended: 'Suspended',
    shown: (n: number) => `Only the first ${n} are listed`,
    loadFailed: 'Could not load the holders',
    inSpace: (space: string) => `in "${space}"`,
    addSelected: (n: number) => `Add ${n}`,
    adding: 'Adding…',
    typeToSearch: 'Enter a name to search.',
    noResult: 'No results.',
    alreadyHolds: 'Granted',
  },

  del: {
    title: (name: string) => `Delete the role "${name}"?`,
    help: (people: number, groups: number) =>
      people + groups === 0
        ? 'No member or group holds this role. This cannot be undone.'
        : `${people} ${people === 1 ? 'member' : 'members'} and ${groups} ${groups === 1 ? 'group' : 'groups'} hold this role and will lose the permissions it grants. This cannot be undone.`,
    spaceHelp: (people: number, groups: number, spaces: number) =>
      `${people} ${people === 1 ? 'member' : 'members'} and ${groups} ${groups === 1 ? 'group' : 'groups'} hold this role in ${spaces} ${spaces === 1 ? 'space' : 'spaces'}. Before deleting it, choose the role they will hold instead.`,
    replaceLabel: 'Replacement role',
    replaceViewer: 'Viewer',
    replaceEditor: 'Editor',
    replaceHelp: 'They are moved to the selected built-in role in the same step as the deletion.',
    confirm: 'Delete',
    deleting: 'Deleting…',
    cancel: 'Cancel',
    deleted: (name: string) => `Role "${name}" deleted.`,
  },

  subject: {
    title: 'Roles',
    personHelp: (name: string) =>
      `The organization roles granted to ${name} directly. Roles obtained through a group are marked as such and managed in the group.`,
    groupHelp: 'The organization roles granted to this group. Every member of the group holds them.',
    none: 'No custom roles.',
    add: 'Add a role',
    addTitle: (name: string) => `Add a role to "${name}"`,
    pick: 'Choose a role',
    noneLeft: 'No further roles can be added.',
    remove: 'Revoke',
    removed: (role: string) => `Revoked "${role}"`,
    added: (role: string) => `Added "${role}"`,
    loadFailed: 'Could not load the roles',
    limit: (n: number) => `A member can be granted at most ${n} roles directly.`,
    openFor: (name: string) => `Roles of ${name}`,
    manage: 'Roles…',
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
    customGroup: "The organization's space roles",
    notAssignable: 'This role includes permissions the current account does not hold in this space',
    outranked:
      'The current account is not permitted to perform this action: it cannot grant permissions it does not hold in this space, or change a member who holds more permissions than it does.',
    takeover: 'Only a member of the space can change the roles that manage it. Take over the space first.',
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
    'tenant.settings.read': 'View organization settings',
    'tenant.settings.write': 'Change organization settings',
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
    'tenant.usage.read': 'View organization usage',
    'tenant.feedback.read': 'Handle feedback',
    'tenant.reports.manage': 'Handle reports',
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
    'tenant.settings.read': 'Read the organization and its settings',
    'tenant.settings.write': 'Change the organization and its settings',
    'tenant.users.read': 'List members and read their accounts, memberships, sessions, identities and passkeys',
    'tenant.users.manage':
      "Change members' accounts, end their sessions, remove identities and passkeys, send password resets",
    'tenant.users.delete': 'Delete members',
    'tenant.invites.manage': 'Create, list and withdraw invitations',
    'tenant.groups.read': 'List groups, their members and their spaces',
    'tenant.groups.manage': 'Create, change and delete groups and their members',
    'tenant.spaces.create': 'Create spaces',
    'tenant.spaces.read': "List the organization's spaces",
    'tenant.spaces.manage':
      'Manage a space without being a member of it: its settings and members, but not its owners or its remote; measure, disable and enable the space',
    'tenant.spaces.takeover':
      'Take over a space (become its owner) or transfer it; recorded in the audit log, and the owners are notified',
    'tenant.spaces.delete': 'Delete spaces',
    'tenant.data.view': 'Open an audited, read-only view of a space',
    'tenant.users.viewAs':
      "View the app as a member sees it: read only, for an hour, audited; never personal spaces, drafts or the member's account",
    'tenant.data.export': 'Export spaces and download the exports',
    'tenant.storage.read': 'Read the storage used by the organization and its members',
    'tenant.recycle.read': 'List the recycle bin',
    'tenant.recycle.restore': 'Restore an item of the recycle bin',
    'tenant.bulk.run': 'Confirm and run bulk actions, and follow their jobs',
    'tenant.usage.read': 'Read the usage of the organization',
    'tenant.feedback.read': 'Read the feedback sent to the organization, close it and answer it',
    'tenant.reports.manage':
      'Read the reports sent to the organization and close them; each action taken needs its own permission as well',
    'tenant.audit.read': 'Read the audit log',
    'tenant.tokens.read': "List members' API tokens and app authorizations",
    'tenant.tokens.revoke': "Revoke members' API tokens and app authorizations",
    'tenant.permissions.read': 'List the permission keys',
    'tenant.github.manage':
      "Install the site's GitHub App on the organization's GitHub account, and view, change or disconnect its installations",
    'tenant.storage.manage':
      "See, set, check and remove the organization's storage target: the GitHub organization its spaces' repositories are created in",
    'tenant.daily.manage': "View, enable, write, test and remove the organization's daily text interfaces",
    'tenant.captcha.manage': "View, set, test and remove the organization's captcha provider and its keys",
    // Only the built-in administrator holds these four; the built-in role's list shows them.
    'tenant.roles.manage':
      "Create, change, delete and give the organization's roles and the roles of its spaces; held by the built-in administrator role only",
    'tenant.signin.manage':
      "Add, change, test and remove the organization's single sign-on providers, and route its verified domains to them; held by the built-in administrator role only",
    'tenant.mail.manage':
      "View, change and remove the organization's mail server, and send a test message through it; held by the built-in administrator role only",
    'tenant.domains.manage':
      "Claim the organization's email domains, verify them by DNS, prevent other organizations from using them, and remove them; held by the built-in administrator role only",
  },
}
