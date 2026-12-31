// The words of menus where the "…" at their end depends on more than the item itself (docs/design/copy.md, "Form").

import { clientOs } from '@/lib/clientInfo'
import { t } from '.'

// Settings opens a page, so its item has no "…"; only a Mac's own rules ask for one there.
const onMac = () => clientOs() === 'macos'
export const settingsItem = (): string => (onMac() ? t.userMenu.settingsMac : t.userMenu.settings)
export const spaceSettingsItem = (): string => (onMac() ? t.spaces.settingsMac : t.spaces.settings)

// The words of a menu item on a button, which has no "…" even where it opens the same window.
export const onButton = (label: string): string => label.replace(/…$/u, '')
