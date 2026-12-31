// What the search finds inside each section of the settings, beside the pages themselves: their headings and settings, by
// the texts the page shows. A condition here is the page's own. findAnchors.test.tsx opens every section and fails for
// an anchor that leads nowhere.

import type { Anchor } from '@/components/find/types'
import { inShell, noticesByShell, pushesByShell } from '@/lib/shell'
import { CLOUD, hasSpaceParts, hasStorageParts, STORAGE_PART, type SectionId, type Visibility } from './sections'

export interface SettingsContext extends Visibility {
  // The account's page lists several addresses (features `accounts.multipleEmails`).
  multipleEmails: boolean
  // The person's tokens are listed: tokens can be made, or some are left. Absent is so.
  tokensListed?: boolean
}

const account = (c: SettingsContext) => c.mode === 'accounts' && c.signedIn
const web = () => !inShell()
const device = (c: SettingsContext) => hasStorageParts(c).device
const cloud = (c: SettingsContext) => hasStorageParts(c).cloud

export const SETTINGS_ANCHORS: Record<SectionId, readonly Anchor<SettingsContext>[]> = {
  profile: [
    { at: (w) => w.people.profile.name },
    { at: (w) => w.people.profile.username },
    { at: (w) => w.people.profile.email },
    { at: (w) => w.mail.emails.title, when: (c) => c.multipleEmails },
    { at: (w) => w.groups.account.title, help: (w) => w.groups.account.help },
    { at: (w) => w.myExports.account.copyTitle, help: (w) => w.myExports.account.copyHelp, when: account },
    { at: (w) => w.deleteAccount.title, when: account },
  ],
  preferences: [
    { at: (w) => w.t.prefs.appearance },
    { at: (w) => w.t.prefs.mode, help: (w) => w.t.prefs.modeHelp },
    { at: (w) => w.t.prefs.palette, help: (w) => w.t.prefs.paletteHelp },
    { at: (w) => w.t.prefs.language, help: (w) => w.t.prefs.languageHelp },
    { at: (w) => w.t.prefs.editorTitle },
    { at: (w) => w.t.prefs.uploadOriginal, help: (w) => w.t.prefs.uploadOriginalHelp },
    { at: (w) => w.t.peek.clickTitle, help: (w) => w.t.peek.clickHelp },
    { at: (w) => w.t.prefs.pageWidth, help: (w) => w.t.prefs.pageWidthHelp },
    { at: (w) => w.t.prefs.editMode, help: (w) => w.t.prefs.editModeHelp },
    { at: (w) => w.t.prefs.homeTitle },
    { at: (w) => w.t.prefs.variety, help: (w) => w.t.prefs.varietyHelp },
    { at: (w) => w.licenses.title },
  ],
  notifications: [
    { at: (w) => w.notify.push.device, when: () => web() || noticesByShell() || pushesByShell() },
    { at: (w) => w.notify.push.groupsHeading, when: account },
    { at: (w) => w.notify.push.details, when: account },
  ],
  security: [
    { at: (w) => w.signin.methods.title, help: (w) => w.signin.methods.help },
    { at: (w) => w.clients.devices.title },
  ],
  blocked: [{ at: (w) => w.blocking.section.title }],
  tokens: [{ at: (w) => w.tokens.yours, when: (c) => c.tokensListed !== false }],
  connections: [],
  organizations: [{ at: (w) => w.orgs.mine }, { at: (w) => w.orgs.joinHeading, help: (w) => w.orgs.joinHelp }],
  groups: [{ at: (w) => w.groups.mine.title, help: (w) => w.groups.mine.help }],
  general: [
    { at: (w) => w.t.general.nameTitle },
    { at: (w) => w.people.spaceIcon.title, help: (w) => w.people.spaceIcon.help },
    { at: (w) => w.t.inboxSetting.title },
    { at: (w) => w.t.general.checkTitle, help: (w) => w.t.general.checkHelp },
    { at: (w) => w.t.general.auto.title, help: (w) => w.t.general.auto.description },
  ],
  types: [
    { at: (w) => w.props.types.title, help: (w) => w.props.types.help },
    { at: (w) => w.props.bindings.title, help: (w) => w.props.bindings.help },
  ],
  templates: [
    { at: (w) => w.templates.settings.title },
    { at: (w) => w.templates.defaults.title, help: (w) => w.templates.defaults.help },
  ],
  home: [{ at: (w) => w.home.title, help: (w) => w.home.settings.help }],
  members: [{ at: (w) => w.t.members.title, help: (w) => w.t.members.intro }],
  sync: [{ at: (w) => w.moves.card.title }],
  publishing: [{ at: (w) => w.publish.panel.title }],
  import: [
    { at: (w) => w.t.import.settingsTitle, when: (c) => c.canWrite },
    { at: (w) => w.t.exporting.spaceTitle, when: (c) => hasSpaceParts(c) && c.canExport !== false },
    { at: (w) => w.myExports.title, help: (w) => w.myExports.description, when: account },
  ],
  storage: [
    { at: (w) => w.deviceStorage.thisDevice, when: (c) => device(c) && cloud(c) },
    { at: (w) => w.deviceStorage.cloudPart, when: (c) => device(c) && cloud(c), query: `${STORAGE_PART}=${CLOUD}` },
  ],
  about: [{ at: (w) => w.about.copy }],
}
