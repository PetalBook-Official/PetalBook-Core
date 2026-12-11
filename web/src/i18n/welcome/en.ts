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
  personalHint: 'Only shared spaces can be picked, not personal ones.',
  siteHint:
    'Prefer a space of the site’s own scope. A space of an organisation can be picked too; its name is shown beside it.',
  inOrg: (org: string) => ` (${org})`,
  save: 'Save',
  saved: 'Saved.',
  failed: 'Could not save.',
  status: {
    heading: 'The template now',
    unset: 'No template is set, so new accounts get no welcome pages.',
    inherited: 'This organisation sets none of its own and follows the site’s template.',
    own: 'This organisation’s own template.',
    site: 'The site’s template.',
    ok: 'Ready',
    missing: 'Missing: the space was deleted, so nobody is given welcome pages now.',
    too_large: 'Over the limits: the space has grown, so the copy is skipped.',
    disabled: 'The space is switched off, so it cannot be copied for now.',
    pages: (n: number, max: number) => `${n} of ${max} pages`,
    size: (used: string, max: string) => `${used} of ${max} of attachments`,
    capsNote: 'A template holds at most 200 pages and 50 MB of attachments.',
  },
  lock: {
    label: 'Lock: every organisation must use this template',
    help: 'Locked, organisations can no longer pick their own.',
    lockedBySite: 'The site locked the template; this organisation cannot change it.',
    lockedOwn: 'Locked: every organisation uses this template.',
  },
  preview: 'Preview what a new person gets',
  previewHint: 'Opens the template space.',
}
