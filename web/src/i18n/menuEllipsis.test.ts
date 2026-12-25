import { describe, expect, it } from 'vitest'

// The macOS convention for menus (docs/design/copy.md, "Form"): an item that opens a window, or asks something, before
// anything happens ends with "…"; one that acts at once, only shows something, or goes to a page has none. What a key
// does is in its handler, so the two lists below are kept by hand: a new menu item is added to one of them.

const files = import.meta.glob<Record<string, unknown>>(['./{en-US,zh-CN}.ts', './*/{en-US,zh-CN}.ts'], {
  eager: true,
})
const LANGS = ['en-US', 'zh-CN'] as const

// "manage.rename" is in ./{lang}.ts; "sharing:share" in ./sharing/{lang}.ts.
function label(lang: string, key: string): unknown {
  const [dir, path] = key.includes(':') ? key.split(':') : ['', key]
  const file = files[dir ? `./${dir}/${lang}.ts` : `./${lang}.ts`]
  for (const root of Object.values(file ?? {})) {
    const found = path!.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], root)
    if (found !== undefined) return found
  }
  return undefined
}

const ASKS = [
  // The page's menu, rows of files, the selection, New and the space menu.
  'pageMenu.openSearch',
  'icons.menu',
  'cover.add',
  'cover.change',
  'pageWidth.menu',
  'exporting.menu',
  'exporting.folderMenu',
  'editor.move',
  'editor.delete',
  'manage.newFolder',
  'manage.rename',
  'manage.setType',
  'manage.setTemplate',
  'manage.setField',
  'manage.editTags',
  'manage.move',
  'manage.delete',
  'todos:page.action',
  'sharing:share',
  'sharing:removeRow',
  'pageSharing:people.removeAsk',
  'spaces.new',
  'spaces.rename',
  'spaces.removeFromApp',
  'spaces.settings',
  'userMenu.settings',
  'feedback:menu',
  'moderation:report.page',
  'moderation:report.space',
  'moderation:report.person',
  // Tags and the editor.
  'tagColor.custom',
  'tags.rename',
  'tags.merge',
  'tags.delete',
  'toolbar.link',
  'slash.items.image',
  'slash.items.file',
  'slash.items.page',
  // Settings.
  'members.leave',
  'members.remove',
  'settings.changePasswordMenu',
  'settings.remove',
  'signin:passkeys.rename',
  'signin:passkeys.remove',
  'mail:emails.removeAsk',
  'groups:space.remove',
  // Administration.
  'admin:spaces.transfer',
  'admin:spaces.disable',
  'admin:daily.deleteAsk',
  'admin:daily.list.addApi',
  'admin:daily.list.addLines',
  'admin:daily.list.deleteLines',
  'manage:spaces.view',
  'manage:spaces.export',
  'manage:spaces.delete',
  'manage:recycle.export',
  'manage:recycle.purge',
  'manage:people.deletePerson',
  'manage:bulk.buttons.delete_spaces',
  'manage:bulk.buttons.delete_users',
  'manage:bulk.buttons.disable_spaces',
  'manage:bulk.buttons.enable_spaces',
  'manage:bulk.buttons.disable_users',
  'manage:bulk.buttons.enable_users',
  'manage:bulk.buttons.restore',
  'manage:bulk.buttons.purge',
  'manage:bulk.buttons.evict',
  'manage:bulk.buttons.pin',
  'manage:bulk.buttons.unpin',
  'manage:bulk.buttons.export',
  'manage:bulk.buttons.move_storage',
  'tenantMoves:space.action',
  'publish:admin.action',
  'storage:spaces.evict',
  'storage:spaces.archive',
  'domains:site.transfer',
  'domains:requests.denyAsk',
  'safeguards:approvals.denyAsk',
  'security:providers.edit',
  'security:providers.delete',
  'security:audit.purge.open',
  'tenants:plans.deleteAsk',
  'tenants:plans.removeAsk',
  'roles:edit',
  'roles:delete',
  'roles:holders.menu',
  'roles:subject.manage',
  'mail:org.remove',
  'mail:orgCaptcha.remove',
  'console:members.makeEmergency',
  'console:members.releaseEmergency',
  'console:members.remove',
  'console:users.delete',
  'console:person.export',
  'announcements:create.copy',
  'announcements:sent.endBar',
  'announcements:sent.withdraw',
  'announcements:editor.remove',
]

const ACTS = [
  'peek.expand',
  'manage.open',
  'manage.newPage',
  'manage.openNewTab',
  'manage.openNewTabInApp',
  'manage.select',
  'list.newPage',
  'nav.quickNote',
  'history.open',
  'pageMenu.goToFolder',
  'pageLinks.backlinksOpen',
  'editor.saveVersion',
  'pins.pin',
  'pins.unpin',
  'cover.removeCover',
  'userMenu.admin',
  'userMenu.signOut',
  'tagColor.none',
  'block.duplicate',
  'block.moveUp',
  'block.moveDown',
  'block.delete',
  'toolbar.insert',
  'slash.items.table',
  'slash.items.date',
  'publish:menu.publish',
  'publish:menu.unpublish',
  'publish:menu.copy',
  'publish:admin.lift',
  'admin:spaces.enable',
  'storage:spaces.restore',
  'domains:requests.approve',
  'safeguards:approvals.approve',
  'security:providers.test',
  'security:providers.refresh',
  'tenants:scope.manageAs',
  'announcements:sent.duplicate',
  'console:users.copyUsername',
  'pageSharing:people.withdraw',
  'pageSharing:people.resend',
]

const strings = (value: unknown, path: string, out: [string, string][] = []) => {
  if (typeof value === 'string') out.push([path, value])
  else if (value && typeof value === 'object')
    for (const [k, v] of Object.entries(value)) strings(v, `${path}.${k}`, out)
  return out
}
const all = Object.entries(files).flatMap(([file, mod]) => strings(mod, file))

describe('the "…" of menu items', () => {
  it.each(LANGS)('ends what asks first with it (%s)', (lang) => {
    const wrong = ASKS.filter((key) => !/[^\s.…]…$/u.test(String(label(lang, key))))
    expect(wrong).toEqual([])
  })

  it.each(LANGS)('leaves what acts at once without it (%s)', (lang) => {
    const wrong = ACTS.filter((key) => {
      const text = label(lang, key)
      return typeof text !== 'string' || /…|\.\.\./u.test(text)
    })
    expect(wrong).toEqual([])
  })

  it('is one character, never three dots, with no space before it', () => {
    expect(all.filter(([, text]) => /\.\.\.|\s…$/u.test(text))).toEqual([])
  })

  it('is not in a title (but that of something under way)', () => {
    const titles = all.filter(([path]) => /(\.title|Title)$/u.test(path))
    expect(titles.filter(([, text]) => text.endsWith('…') && !/ing( in)?…$|……$/u.test(text))).toEqual([])
  })
})
