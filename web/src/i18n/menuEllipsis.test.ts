import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { onButton, settingsItem, spaceSettingsItem } from './menuWords'

// The "…" of menus (docs/design/copy.md, "Form"): an item that opens a window, or asks something, before anything
// happens ends with it; one that acts at once, only shows something, or goes to a page has none. What a key does is in
// its handler, so the two lists below are kept by hand: a new menu item is added to one of them. Settings has it on a
// Mac only (./menuWords), and a button never has it, also where a menu has the same words.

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
  'todos:row.edit',
  'todos:row.setTime',
  'todos:row.change',
  'copyPages:menu',
  'copyPages:menuTodos',
  'sharing:share',
  'sharing:removeRow',
  'pageSharing:people.removeAsk',
  'spaces.new',
  'spaces.rename',
  'spaces.removeFromApp',
  'spaces.invite',
  'spaces.addPeople',
  'spaces.settingsMac',
  'userMenu.settingsMac',
  'feedback:menu',
  'moderation:report.page',
  'moderation:report.space',
  'moderation:report.person',
  'blocking:menu.block',
  'blocking:members.withdraw',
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
  'spaces.settings',
  'userMenu.settings',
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
  'kept:keep',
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

describe('the "…" of Settings', () => {
  afterEach(() => vi.unstubAllGlobals())
  const labels = () => [settingsItem(), spaceSettingsItem()].map((label) => label.endsWith('…'))
  const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'

  it.each([
    ['a Mac', MAC, 0, true],
    ['an iPad, which says it is a Mac', MAC, 5, false],
    ['an iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)', 5, false],
    ['Android', 'Mozilla/5.0 (Linux; Android 16; Pixel 9)', 5, false],
    ['Windows', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0, false],
    ['Linux', 'Mozilla/5.0 (X11; Linux x86_64)', 0, false],
  ])('is there on a Mac only: %s', (_, userAgent, maxTouchPoints, dots) => {
    vi.stubGlobal('navigator', { userAgent, maxTouchPoints })
    expect(labels()).toEqual([dots, dots])
  })
})

// Words with "…" that say what is under way ("Saving…"), which a button does show.
const underWay = (text: string) => /^(?:Confirm in the prompt|Another)…|^(?:\S+ )?\S+ing\b/u.test(text)
const dotted = (key: string) => {
  const text = label('en-US', key)
  return typeof text === 'string' && text.endsWith('…') && !underWay(text)
}

// The words with "…" that a button shows as they are. A label is followed through the imports of the words and plain
// constants (`const w = ts.passkeys`).
const BUTTONS = new Set(['Button', 'button', 'RowAction', 'Tool', 'BarButton', 'MeRow'])
const sources = import.meta.glob<string>(['/src/**/*.tsx', '!/src/**/*.test.tsx'], {
  eager: true,
  query: '?raw',
  import: 'default',
})

function dottedButtons(path: string, source: string): string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const names = new Map<string, string>()
  const keyOf = (e: ts.Expression): string | undefined => {
    if (ts.isIdentifier(e)) return names.get(e.text)
    if (!ts.isPropertyAccessExpression(e)) return undefined
    const root = keyOf(e.expression)
    return root === undefined ? undefined : `${root}${root === '' || root.endsWith(':') ? '' : '.'}${e.name.text}`
  }
  const found: string[] = []
  const visit = (node: ts.Node, inButton: boolean) => {
    if (ts.isImportDeclaration(node)) {
      const from = /^@\/i18n(?:\/(\w+))?$/.exec((node.moduleSpecifier as ts.StringLiteral).text)
      const named = node.importClause?.namedBindings
      if (from && named && ts.isNamedImports(named))
        for (const n of named.elements) names.set(n.name.text, from[1] ? `${from[1]}:` : '')
      return
    }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const key = keyOf(node.initializer)
      if (key !== undefined) names.set(node.name.text, key)
    }
    if (ts.isCallExpression(node) && node.expression.getText() === 'onButton') return
    if (ts.isJsxOpeningLikeElement(node) || ts.isJsxElement(node)) {
      const tag = (ts.isJsxElement(node) ? node.openingElement : node).tagName.getText()
      if (BUTTONS.has(tag)) inButton = true
      else if (/Item$/.test(tag)) inButton = false
    }
    if (inButton && ts.isPropertyAccessExpression(node)) {
      const key = keyOf(node)
      if (key !== undefined && dotted(key))
        found.push(`${path}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${key}`)
    }
    ts.forEachChild(node, (child) => visit(child, inButton))
  }
  visit(file, false)
  return found
}

describe('the words of a button', () => {
  it('lose the "…"', () => {
    expect([onButton('Share…'), onButton('分享…'), onButton('Pin')]).toEqual(['Share', '分享', 'Pin'])
  })

  it('are never shown with it', () => {
    expect(Object.entries(sources).flatMap(([path, source]) => dottedButtons(path, source))).toEqual([])
  })
})
