import { describe, expect, it } from 'vitest'
import { BIG_PATTERN } from '@/testing/touch'

// The owner's rule: a control that is small for a mouse stays small to look at on a touch screen, and has a tap area of
// 44 px by the invisible box of `touch-hit` / `touch-hit-y` (index.css). Drawing a control 44 px big instead
// (`pointer-coarse:min-h-11`, `max-md:h-12`, `size-[44px]` and the like, under any variant) is only for what is 44 px anyway: a menu row, a list row, a label row of a checkbox. A file that has such a class must be listed here, with how many
// and why; a new one in any other file (or one more in a listed file) fails, and the answer is the utility.

// Every source file of the app as text (not the tests, which talk about the classes).
const sources = import.meta.glob(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>
const BIG = new RegExp(BIG_PATTERN, 'g')

const ALLOWED: Record<string, { max: number; why: string }> = {
  'components/settings/storage/AutoSections.tsx': { max: 1, why: 'a row of a list: a kind and its time' },
  'components/settings/storage/KindRow.tsx': { max: 1, why: 'a row of a list, the label of its checkbox' },
  'components/settings/SettingsParts.tsx': {
    max: 2,
    why: 'the row of one setting: rows that follow each other keep the tap areas of their switches apart, and the row that is pressed as a whole',
  },
  'components/editor/BubbleToolbar.tsx': { max: 1, why: 'the address field of the link bubble' },
  'components/layout/SpaceMenu.tsx': {
    max: 5,
    why: "rows of the space menu: the pin that is a row's second half, and the two buttons under the head (44 px anyway)",
  },
  'components/layout/menuParts.tsx': { max: 4, why: 'rows of the space menu and its search field' },
  'components/admin/announcements/PickOrType.tsx': { max: 1, why: 'rows of a menu' },
  'components/ui/filter-chip.tsx': { max: 1, why: 'rows of a menu' },
  'components/admin/usage/SpreadRing.tsx': { max: 1, why: 'rows of the version list (the whole row is the target)' },
  'components/ui/dropdown-menu.tsx': { max: 6, why: 'rows of a menu, a switch row and a button row among them' },
  'components/ui/context-menu.tsx': { max: 1, why: 'rows of a menu' },
  'components/ui/action-menu.tsx': { max: 2, why: 'rows of the action list and its search field' },
  'components/editor/slash/SlashMenu.tsx': { max: 1, why: 'rows of the slash menu' },
  'components/admin/AdminLayout.tsx': {
    max: 5,
    why: 'the rail of the administration: full rows, and icon rows that are 44 px wide when it is folded (nothing around them gives room for a box)',
  },
  'components/admin/ScopeSelector.tsx': {
    max: 4,
    why: 'a selector as wide as the rail, its option rows and its search field',
  },
  'components/admin/SettingsPanel.tsx': {
    max: 3,
    why: 'label rows of checkboxes and radios: the whole row is the target',
  },
  'components/admin/manage/StorageVisuals.tsx': { max: 4, why: 'rows of a list' },
  'components/calendar/CalendarView.tsx': { max: 1, why: 'a row (a page of the day) in a list' },
  'components/onboarding/Tour.tsx': {
    max: 3,
    why: 'the welcome on a phone fills the screen: its two large buttons at the bottom, as the owner asked, and the line at the top',
  },
  'components/admin/reports/CloseDialog.tsx': { max: 1, why: 'label rows of checkboxes' },
  'components/admin/ReportsPanel.tsx': { max: 1, why: 'the two lines of a table cell, which clips a larger tap area' },
  'components/feedback/FeedbackDialog.tsx': { max: 3, why: 'label rows of checkboxes' },
  'components/favorites/SidebarFavorites.tsx': {
    max: 1,
    why: 'a row of the sidebar that is no link: as tall as the links',
  },
  'components/files/SetFieldDialog.tsx': { max: 1, why: 'a label row of a checkbox' },
  'components/layout/AppSidebar.tsx': {
    max: 8,
    why: 'rows of the sidebar and what stands for them, and the chevron of a folder row (44 by 44 beside its icon, which the row is indented for: a box around a smaller one would cover the icon)',
  },
  'components/layout/NewLocalSpaceDialog.tsx': { max: 1, why: 'a label row of a checkbox' },
  'components/layout/RemoveSpaceDialog.tsx': { max: 1, why: 'a label row of a checkbox' },
  'components/layout/topBarStyles.ts': {
    max: 1,
    why: 'a segment of the top bar group: 44 px wide by layout (the group is a row of segments), the box grows only above and below',
  },
  'components/auth/AuthLayout.tsx': {
    max: 2,
    why: 'the card of the sign-in and sibling pages: its fields and buttons are 44 px on a touch screen, as the sign-in brief asks',
  },
  'components/auth/ProviderButtons.tsx': {
    max: 1,
    why: "the wide sign-in buttons: 44 px for a mouse too, as the brands' guidelines ask, and not less on a touch screen",
  },
  'components/todos/TodosPage.tsx': { max: 1, why: 'the line a to-do is added in, which holds its two buttons' },
  'components/todos/ReminderFields.tsx': { max: 1, why: 'the label row of the email checkbox' },
  'components/ui/date-grid.tsx': { max: 1, why: 'the days of a month, side by side with no room between them' },
  'pages/auth/ConsentPage.tsx': { max: 1, why: 'rows of a block: the whole row is the label of its switch' },
  'pages/auth/LoginPage.tsx': {
    max: 1,
    why: 'the row that shows the address in place of its field: as tall as the fields of the same card',
  },
  'components/admin/AuditSection.tsx': { max: 1, why: 'a row of the log (the whole row is the target)' },
  'components/todos/TodoRow.tsx': {
    max: 1,
    why: 'the line of the time beside the title, as tall as the row; nothing to tap',
  },
  'components/ui/data-table.tsx': { max: 1, why: 'a row of the narrow form (the whole row is the target)' },
  'lib/density.ts': { max: 1, why: 'the line of a captcha place: the whole row is the target' },
  'lib/listRow.ts': { max: 1, why: 'the row of a list (the whole row is the target)' },
  'lib/touch.ts': { max: 1, why: 'the helper itself: a segment 44 px wide' },
}

describe('touch targets: a compact control uses touch-hit, not a 44 px look', () => {
  const found = new Map<string, number>()
  for (const [file, text] of Object.entries(sources)) {
    const n = (text.match(BIG) ?? []).length
    if (n > 0) found.set(file.replace('/src/', ''), n)
  }

  it('has a 44 px look only in the files that are allowed to, as many times as they are', () => {
    const over = [...found]
      .filter(([f, n]) => n > (ALLOWED[f]?.max ?? 0))
      .map(([f, n]) => `${f}: ${n} (allowed ${ALLOWED[f]?.max ?? 0})`)
    expect(
      over,
      'use touch-hit / touch-hit-y (index.css) for a compact control, or list the file with its reason',
    ).toEqual([])
  })

  it('lists no file that has no such class any more (the list stays honest)', () => {
    const stale = Object.keys(ALLOWED).filter((f) => !found.has(f))
    expect(stale).toEqual([])
  })

  it('gives every allowed file a reason', () => {
    for (const [f, a] of Object.entries(ALLOWED)) expect(a.why.length, f).toBeGreaterThan(10)
  })
})

describe('touchField is for raw fields, never for a Button', () => {
  it('is not applied in a file that also draws a Button with it', () => {
    const bad: string[] = []
    for (const [file, text] of Object.entries(sources)) {
      if (file.endsWith('/lib/touch.ts')) continue
      // A <Button ...> (or buttonVariants) whose props mention touchField.
      for (const m of text.matchAll(/<Button\b[^>]*?>/gs)) if (m[0].includes('touchField')) bad.push(file)
      if (/buttonVariants\([^)]*touchField/s.test(text)) bad.push(file + ' (buttonVariants)')
    }
    expect(bad).toEqual([])
  })
})
