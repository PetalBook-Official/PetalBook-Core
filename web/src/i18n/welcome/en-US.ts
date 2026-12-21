// The administration's Welcome pages: an administrator picks a space as the template, and each new account is given a copy
// (docs/api.md, "Welcome pages").

import type { WelcomeMessages } from '../welcomeTypes.ts'

export const welcomeEn: WelcomeMessages = {
  tab: 'Welcome pages',
  title: 'Welcome pages',
  helpSite:
    'At its first sign-in, a new account gets a copy of the chosen space in its own personal space, in a "Getting started" folder.',
  helpOrg:
    'At their first sign-in, new people of this organisation get a copy of the chosen space in their personal space, in a "Getting started" folder.',
  loadFailed: 'Could not load the welcome pages setting',
  pickLabel: 'Template space',
  search: 'Search spaces',
  searchLabel: 'Search spaces by name',
  none: 'None (keep the existing guided tour)',
  noMatch: 'No space matches.',
  personalHint: 'Only a shared space you can read yourself can be picked, not a personal one.',
  siteHint: 'Only spaces of the site’s own scope are offered.',
  inOrg: (org: string) => ` (${org})`,
  save: 'Save',
  failed: 'Could not save.',
  status: {
    heading: 'The template now',
    unset: 'No template is set, so new accounts get no welcome pages.',
    noneOwn: 'This organisation chose none: its new people get no welcome pages, whatever the site’s template.',
    inherited: 'This organisation sets none of its own and follows the site’s template.',
    own: 'This organisation’s own template.',
    site: 'The site’s template.',
    ok: 'Ready',
    missing: 'Missing: the space was deleted, so nobody is given welcome pages now.',
    too_large: 'Over the limits: the space has grown, so the copy is skipped.',
    disabled: 'The space is switched off, so it cannot be copied for now.',
    not_allowed:
      'Not allowed here: the space belongs to another organisation, so nobody is given welcome pages until another is picked.',
    evicted: 'The space is not on this server right now; it is measured again once it is opened.',
    archived: 'The space is archived; it is measured again once it is restored.',
    pages: (n: number, max: number) => `${n} of ${max} pages`,
    size: (used: string, max: string) => `${used} of ${max} of attachments`,
    capsNote: 'A template holds at most 200 pages and 50 MB of attachments.',
    capsNoteFolders: 'Each language folder holds at most 200 pages and 50 MB of attachments.',
  },
  lock: {
    label: 'Lock: every organisation must use this template',
    help: 'Locked, organisations can no longer pick their own.',
    lockedBySite: 'The site locked the template; this organisation cannot change it.',
    lockedOwn: 'Locked: every organisation uses this template.',
  },
  languages: {
    heading: 'Languages',
    folders: 'Language folders (a person is given the contents of one):',
    folder: (language: string, pages: number, max: number) => `${language}: ${pages} of ${max} pages`,
    fallback: (language: string, folder: string) => `${language}: given the ${folder} folder`,
    nothing: (language: string) => `${language}: no folder fits, so people get nothing`,
    outside: (n: number) => `${n} ${n === 1 ? 'page is' : 'pages are'} outside the language folders and ignored.`,
    whole: 'No language folders: the template is copied whole, in the person’s language.',
    tooLargeFolder: 'A language folder is over a cap, so nobody is given a copy.',
  },
  builtin: {
    lead: 'Or start from the welcome pages that come with the server, in English and Chinese.',
    button: 'Use the built-in welcome pages',
    title: 'Use the built-in welcome pages?',
    body: 'This makes a space with English and Chinese welcome pages, one folder per language, and sets it as the site’s template. You can edit its pages like any space’s.',
    replaces: 'It replaces the template that is set now.',
    confirm: 'Use them',
    cancel: 'Cancel',
    made: (name: string) => `Made “${name}” and set it as the template.`,
    reused: (name: string) =>
      `The built-in space “${name}” exists already and is the template again. Its edits are kept.`,
    failed: 'Could not use the built-in welcome pages.',
  },
  preview: 'Preview what a new person gets',
  previewHint: 'Opens the template space.',
}
