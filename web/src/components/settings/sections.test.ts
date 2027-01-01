import { describe, expect, it } from 'vitest'
import {
  defaultSection,
  groupsOf,
  hasGroupsPart,
  hasHomePart,
  isSectionId,
  resolveSection,
  sectionFromPath,
  settingsPath,
  settingsPlace,
  unavailableSections,
  visibleSections,
  type Visibility,
} from './sections'

const single: Visibility = { mode: 'single', signedIn: false, hasSpace: true, canRead: true, canWrite: true }
const member: Visibility = { mode: 'accounts', signedIn: true, hasSpace: true, canRead: true, canWrite: true }
const viewer: Visibility = { ...member, canWrite: false }
const ids = (v: Visibility) => visibleSections(v).map((s) => s.id)

describe('the parts that had a section of their own', () => {
  it('the groups one administers are for a signed-in person who administers one', () => {
    expect(hasGroupsPart(member)).toBe(false)
    expect(hasGroupsPart({ ...member, administersGroup: true })).toBe(true)
    expect(hasGroupsPart({ ...member, mode: 'single', administersGroup: true })).toBe(false)
  })
  it("the home page's text is for who reads and manages the space", () => {
    expect(hasHomePart(member)).toBe(false)
    expect(hasHomePart({ ...member, canManage: true })).toBe(true)
    expect(hasHomePart({ ...member, canManage: true, canRead: false })).toBe(false)
    expect(hasHomePart({ ...member, canManage: true, hasSpace: false })).toBe(false)
  })
  it('are not sections', () => {
    for (const id of ['blocked', 'groups', 'home']) expect(isSectionId(id)).toBe(false)
  })
})

describe('which sections are shown', () => {
  it("single-user mode has only what applies: preferences, and the space's general, types, templates and import", () => {
    expect(ids(single)).toEqual(['preferences', 'notifications', 'general', 'types', 'templates', 'import', 'about'])
  })
  it('the engine of several local spaces adds sync, which the engine of one space does not have', () => {
    expect(ids({ ...single, localSync: true })).toEqual([
      'preferences',
      'notifications',
      'general',
      'types',
      'templates',
      'sync',
      'import',
      'about',
    ])
    expect(ids(single)).not.toContain('sync')
    // No space, nothing to sync.
    expect(ids({ ...single, localSync: true, hasSpace: false })).toEqual(['preferences', 'notifications', 'about'])
  })
  it('a member has the account and the space, with its members and sync', () => {
    expect(ids(member)).toEqual([
      'profile',
      'preferences',
      'notifications',
      'security',
      'tokens',
      'connections',
      'organizations',
      'general',
      'types',
      'templates',
      'members',
      'sync',
      'publishing',
      'import',
      'storage',
      'about',
    ])
  })
  it('someone who may only read has the Import & export section (to export), and sees the members', () => {
    expect(ids(viewer)).toEqual([
      'profile',
      'preferences',
      'notifications',
      'security',
      'tokens',
      'connections',
      'organizations',
      'general',
      'types',
      'templates',
      'members',
      'sync',
      'publishing',
      'import',
      'storage',
      'about',
    ])
  })
  it('there is no My data section: its address names none', () => {
    expect(ids(member)).not.toContain('data')
    expect(isSectionId('data')).toBe(false)
  })
  const place = (v: Visibility) => visibleSections(v).find((s) => s.id === 'import')?.group
  it('Import & export is under the space while there is something to import into or export', () => {
    expect(place(member)).toBe('space')
    expect(place({ ...viewer, canExport: true })).toBe('space')
    expect(place({ ...member, canExport: false })).toBe('space')
    expect(place(single)).toBe('space')
  })
  it('a signed-in person keeps it for My exports, under the account, when the space offers neither', () => {
    for (const v of [
      { ...viewer, canExport: false },
      { ...member, hasSpace: false },
      { ...member, canRead: false, canWrite: false },
    ]) {
      expect(place(v)).toBe('account')
      expect(ids(v).indexOf('import')).toBe(ids(v).indexOf('organizations') - 1)
      expect(groupsOf(visibleSections(v)).filter((g) => g.group === 'account')).toHaveLength(1)
    }
  })
  it('is not listed under the account while the spaces are not yet known', () => {
    expect(ids({ ...member, hasSpace: false, spacesPending: true })).not.toContain('import')
  })
  it('on a server of one person, and signed out, it is only for a space', () => {
    expect(ids({ ...single, hasSpace: false })).not.toContain('import')
    expect(ids({ ...single, canWrite: false, canExport: false })).not.toContain('import')
    expect(ids({ ...member, signedIn: false, hasSpace: false })).not.toContain('import')
  })
  it('a space that cannot be read shows no members', () => {
    expect(ids({ ...member, canRead: false, canWrite: false })).toEqual([
      'profile',
      'preferences',
      'notifications',
      'security',
      'tokens',
      'connections',
      'import',
      'organizations',
      'general',
      'sync',
      'storage',
      'about',
    ])
  })
  it('a space that is switched off still has the members section, for leaving it', () => {
    expect(ids({ ...member, canRead: false, canWrite: false, disabled: true })).toEqual([
      'profile',
      'preferences',
      'notifications',
      'security',
      'tokens',
      'connections',
      'import',
      'organizations',
      'general',
      'members',
      'sync',
      'storage',
      'about',
    ])
  })
  it('users and invites are not a section here any more: they are in the administration', () => {
    expect(ids(member)).not.toContain('users')
    expect(isSectionId('users')).toBe(false)
  })
  it('without a space the space sections are not offered', () => {
    expect(ids({ ...member, hasSpace: false })).toEqual([
      'profile',
      'preferences',
      'notifications',
      'security',
      'tokens',
      'connections',
      'import',
      'organizations',
      'storage',
      'about',
    ])
    expect(ids({ ...single, hasSpace: false })).toEqual(['preferences', 'notifications', 'about'])
  })
  it('shows nothing until the session is known', () => {
    expect(ids({ mode: undefined, signedIn: false, hasSpace: true, canRead: true, canWrite: true })).toEqual([])
  })
  it('groups the navigation: account, space', () => {
    expect(groupsOf(visibleSections(member)).map((g) => [g.group, g.sections.map((s) => s.id)])).toEqual([
      ['account', ['profile', 'preferences', 'notifications', 'security', 'tokens', 'connections', 'organizations']],
      ['space', ['general', 'types', 'templates', 'members', 'sync', 'publishing', 'import']],
      ['app', ['storage', 'about']],
    ])
    expect(groupsOf(visibleSections(single)).map((g) => g.group)).toEqual(['account', 'space', 'app'])
  })
})

describe('what this server cannot offer', () => {
  it('hides nothing while nothing is known', () => {
    expect(unavailableSections({})).toEqual([])
  })
  it('hides the connected accounts when no platform can be connected', () => {
    expect(unavailableSections({ connectable: 0 })).toEqual(['connections'])
    expect(unavailableSections({ connectable: 1 })).toEqual([])
  })
  it('hides the tokens when both are off and nothing is left to revoke', () => {
    expect(unavailableSections({ tokensOff: true, kept: 0 })).toEqual(['tokens'])
    expect(unavailableSections({ tokensOff: true, kept: 2 })).toEqual([])
    expect(unavailableSections({ tokensOff: true })).toEqual([])
    expect(unavailableSections({ tokensOff: false, kept: 0 })).toEqual([])
  })
  it('hides publishing when no target is allowed and nothing is published', () => {
    expect(unavailableSections({ publishingOff: true })).toEqual(['publishing'])
  })
})

describe('settings addresses', () => {
  it('reads the section out of /settings/<section>', () => {
    expect(sectionFromPath('/settings/sync')).toBe('sync')
    expect(sectionFromPath('/settings/sync/')).toBe('sync')
    expect(sectionFromPath('/settings')).toBeNull()
    expect(sectionFromPath('/settings/nonsense')).toBeNull()
    expect(sectionFromPath('/s/x/recent')).toBeUndefined()
    expect(sectionFromPath('/settingsx')).toBeUndefined()
    expect(settingsPath('members')).toBe('/settings/members')
  })
  it('knows the pages below a section, which are of that section, and nothing deeper', () => {
    expect(settingsPlace('/settings/security/add')).toEqual({ section: 'security', below: 'add' })
    expect(settingsPlace('/settings/security/add/')).toEqual({ section: 'security', below: 'add' })
    expect(sectionFromPath('/settings/security/add')).toBe('security')
    expect(settingsPlace('/settings/security')).toEqual({ section: 'security' })
    expect(settingsPlace('/settings')).toEqual({})
    for (const path of ['/settings/security/other', '/settings/profile/add', '/settings/nothing/add', '/s/settings/x'])
      expect(settingsPlace(path), path).toBeNull()
    expect(settingsPlace('/settings/security/add/more')).toBeNull()
  })
  it('asks for the first section there is when none, or one that is not available, is named', () => {
    expect(defaultSection(member)).toBe('profile')
    expect(defaultSection(single)).toBe('preferences')
    expect(resolveSection(undefined, member)).toBe('profile')
    expect(resolveSection('users', member)).toBe('profile')
    expect(resolveSection('members', member)).toBe('members')
    expect(resolveSection('members', single)).toBe('preferences')
    expect(resolveSection('import', viewer)).toBe('import')
    expect(resolveSection('import', { ...viewer, canRead: false })).toBe('import')
    expect(resolveSection('profile', single)).toBe('preferences')
    expect(resolveSection('sync', single)).toBe('preferences')
    expect(resolveSection('bogus', member)).toBe('profile')
  })
})

describe('the sign-in link flow', () => {
  it('returns to the security section, where the linked sign-ins are', () => {
    expect(resolveSection('security', member)).toBe('security')
    expect(resolveSection('security', single)).toBe('preferences')
    expect(sectionFromPath('/settings/security')).toBe('security')
  })
})
