import { describe, expect, it } from 'vitest'
import {
  defaultSection,
  groupsOf,
  isSectionId,
  resolveSection,
  sectionFromPath,
  settingsPath,
  visibleSections,
  type Visibility,
} from './sections'

const single: Visibility = { mode: 'single', signedIn: false, hasSpace: true, canRead: true, canWrite: true }
const member: Visibility = { mode: 'accounts', signedIn: true, hasSpace: true, canRead: true, canWrite: true }
const viewer: Visibility = { ...member, canWrite: false }
const ids = (v: Visibility) => visibleSections(v).map((s) => s.id)

describe('the Groups section', () => {
  it('is for a signed-in person who administers a group, and no one else', () => {
    const member: Visibility = { mode: 'accounts', signedIn: true, hasSpace: true, canRead: true, canWrite: true }
    expect(visibleSections(member).map((s) => s.id)).not.toContain('groups')
    expect(visibleSections({ ...member, administersGroup: true }).map((s) => s.id)).toContain('groups')
    expect(visibleSections({ ...member, mode: 'single', administersGroup: true }).map((s) => s.id)).not.toContain(
      'groups',
    )
  })
})

describe('which sections are shown', () => {
  it("single-user mode has only what applies: preferences, and the space's general, types, templates and import", () => {
    expect(ids(single)).toEqual(['preferences', 'general', 'types', 'templates', 'import'])
  })
  it('the engine of several local spaces adds sync, which the engine of one space does not have', () => {
    expect(ids({ ...single, localMulti: true })).toEqual([
      'preferences',
      'general',
      'types',
      'templates',
      'sync',
      'import',
    ])
    expect(ids(single)).not.toContain('sync')
    // No space, nothing to sync.
    expect(ids({ ...single, localMulti: true, hasSpace: false })).toEqual(['preferences'])
  })
  it('a member has the account and the space, with its members and sync', () => {
    expect(ids(member)).toEqual([
      'profile',
      'preferences',
      'security',
      'tokens',
      'connections',
      'usage',
      'organizations',
      'general',
      'types',
      'templates',
      'members',
      'sync',
      'publishing',
      'import',
    ])
  })
  it('someone who may only read has no import (it writes pages) but still sees the members', () => {
    expect(ids(viewer)).toEqual([
      'profile',
      'preferences',
      'security',
      'tokens',
      'connections',
      'usage',
      'organizations',
      'general',
      'types',
      'templates',
      'members',
      'sync',
      'publishing',
    ])
  })
  it('a space that cannot be read shows no members', () => {
    expect(ids({ ...member, canRead: false, canWrite: false })).toEqual([
      'profile',
      'preferences',
      'security',
      'tokens',
      'connections',
      'usage',
      'organizations',
      'general',
      'sync',
    ])
  })
  it('a space that is switched off still has the members section, for leaving it', () => {
    expect(ids({ ...member, canRead: false, canWrite: false, disabled: true })).toEqual([
      'profile',
      'preferences',
      'security',
      'tokens',
      'connections',
      'usage',
      'organizations',
      'general',
      'members',
      'sync',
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
      'security',
      'tokens',
      'connections',
      'usage',
      'organizations',
    ])
    expect(ids({ ...single, hasSpace: false })).toEqual(['preferences'])
  })
  it('shows nothing until the session is known', () => {
    expect(ids({ mode: undefined, signedIn: false, hasSpace: true, canRead: true, canWrite: true })).toEqual([])
  })
  it('groups the navigation: account, space', () => {
    expect(groupsOf(visibleSections(member)).map((g) => [g.group, g.sections.map((s) => s.id)])).toEqual([
      ['account', ['profile', 'preferences', 'security', 'tokens', 'connections', 'usage', 'organizations']],
      ['space', ['general', 'types', 'templates', 'members', 'sync', 'publishing', 'import']],
    ])
    expect(groupsOf(visibleSections(single)).map((g) => g.group)).toEqual(['account', 'space'])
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
  it('asks for the first section there is when none, or one that is not available, is named', () => {
    expect(defaultSection(member)).toBe('profile')
    expect(defaultSection(single)).toBe('preferences')
    expect(resolveSection(undefined, member)).toBe('profile')
    expect(resolveSection('users', member)).toBe('profile')
    expect(resolveSection('members', member)).toBe('members')
    expect(resolveSection('members', single)).toBe('preferences')
    expect(resolveSection('import', viewer)).toBe('profile')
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
