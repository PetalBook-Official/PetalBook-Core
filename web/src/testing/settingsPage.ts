import { act } from 'react'
import { orgPlace, sitePlace } from '@/components/admin/settings/places'
import { tt } from '@/i18n/tenants'
import { click, settle } from './harness'

// The Settings page saves as one (components/admin/settings): a changed row is marked, and the save bar at the bottom
// sends every changed row.
export const saveBar = () => document.querySelector<HTMLElement>('[data-slot="save-bar"]')

// Opens every setting's line (its control and its rule are under it), as a person opens the one they want.
export async function openRows(root: ParentNode = document) {
  for (const b of root.querySelectorAll<HTMLElement>('[data-slot="open-row"][aria-expanded="false"]')) await click(b)
}

// Opens the line kept under this id (`data-setting-id`), on a page where one line is open at a time.
export async function openLine(id: string) {
  await settle(() => document.querySelector(`[data-setting-id="${id}"]`) !== null, `the line ${id}`)
  const b = document.querySelector(`[data-setting-id="${id}"] [data-slot="open-row"][aria-expanded="false"]`)
  if (b) await click(b)
}

// Presses the page's Save and leaves it at that (a feature in use asks for its confirmation before the save ends).
export async function pressSave() {
  await settle(() => saveBar() !== null, 'the save bar')
  await click(saveBar()!.querySelector('[data-slot="save-bar-save"]'))
}

// Presses the page's Save and waits until the requests are done: the bar is gone (all went through) or its Save is
// pressable again (some row stays changed, with its error).
export async function savePage() {
  await pressSave()
  await settle(() => {
    const bar = saveBar()
    return bar === null || !bar.querySelector<HTMLButtonElement>('[data-slot="save-bar-save"]')!.disabled
  }, 'the save to end')
}

// The rule of a row for the layers below, as the segmented control's radios.
export const ruleRadios = (row: ParentNode) => [
  ...row.querySelectorAll<HTMLElement>('[data-slot="segmented"] [role="radio"]'),
]
export const ruleModes = (row: ParentNode) => ruleRadios(row).map((r) => r.dataset.value)
export async function pickRule(row: ParentNode, mode: string) {
  await click(ruleRadios(row).find((r) => r.dataset.value === mode))
}

// Opens the "?" of a row and waits for its text: a help too long for the line under the name is behind it. The
// popover is closed again, so that it does not stand in the way of the next step.
export async function openHelp(row: ParentNode, text: string) {
  await click(row.querySelector('[data-slot="help-popover"]'))
  await settle(() => document.body.textContent!.includes(text), 'the help')
  await closeHelp()
}

export async function closeHelp() {
  await act(async () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  await settle(() => document.querySelector('[data-slot="popover-content"]') === null, 'the help closed')
}

// Opens the tab of a group of the settings (the page is one tab for each) and waits until it is drawn: `ready` says when.
export async function openGroup(group: string, ready: () => boolean) {
  const tab = [...document.querySelectorAll<HTMLAnchorElement>('nav[aria-label] a[href]')].find(
    (a) => a.getAttribute('href')?.split('?')[0] === `/admin/settings/${group}`,
  )
  await click(tab)
  await settle(ready, `the ${group} tab`)
  await openRows()
}

// The platforms of "Storage & sync" → "Connections": one of the entries of the menu behind a button of that name, and
// one of the entries of an opened line's "⋯".
export async function chooseFrom(trigger: string, entry: string) {
  const byName = () =>
    [...document.querySelectorAll<HTMLElement>('button')].find(
      (b) => b.getAttribute('aria-label') === trigger || b.textContent?.trim() === trigger,
    )
  const item = () =>
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent?.trim() === entry)
  await settle(() => byName() !== undefined, `the menu ${trigger}`)
  await click(byName()!)
  await settle(() => item() !== undefined, `the entry ${entry}`)
  await click(item()!)
}

// Brings a setting's line onto a settings tab: opens its group, where it is in one.
export async function revealSetting(key: string) {
  const line = () => document.querySelector(`[data-setting-id$=":${key}"]`)
  const fold = () => document.querySelector(`[data-slot="fold"][data-keys~="${key}"]`)
  await settle(() => line() !== null || fold() !== null, `the setting ${key}`)
  const closed = fold()?.querySelector(':scope > button[aria-expanded="false"]')
  if (closed) await click(closed)
}

// Where a setting's line is: on the page of its subject at the site, and for an organization on the part of its page
// that holds it, as the site sees it.
export function settingAddress(key: string, org?: string) {
  if (org === undefined) {
    const { section, tab } = sitePlace(key)!
    return `/admin/${section}/${tab}`
  }
  const { section } = orgPlace(key)!
  return `/admin/tenants/${org}/settings?group=${section === 'settings' ? 'general' : section}`
}

// The line of a setting on the page that is drawn, opened.
export async function openSetting(key: string, org?: string) {
  await revealSetting(key)
  await openLine(org === undefined ? `site:${key}` : `tenant:${org}:${key}`)
  return document.querySelector<HTMLElement>(`[data-slot="setting-row"][data-key="${key}"]`)!
}

// A number with usual values to press has its field only under "Custom": presses that, where the field is not there.
export async function customValue(root: ParentNode | null) {
  const custom = root?.querySelector<HTMLElement>('[data-slot="usual-value"] [role="radio"][data-value="custom"]')
  if (custom && custom.getAttribute('aria-checked') !== 'true') await click(custom)
}

// An organization's line of a key, opened, with a value of its own where it followed the level above. Returns the line.
export async function ownLine(key: string) {
  await revealSetting(key)
  const row = () => document.querySelector<HTMLElement>(`[data-slot="setting-row"][data-key="${key}"]`)!
  const closed = row().querySelector('[data-slot="open-row"][aria-expanded="false"]')
  if (closed) await click(closed)
  const follow = row().querySelector<HTMLElement>(`[role="switch"][aria-label$="${tt.settings.follow}"]`)
  if (follow?.getAttribute('aria-checked') === 'true') await click(follow)
  return row()
}
