import { useState } from 'react'
import { Switch } from '@/components/ui/switch'
import { NativeSelect } from '@/components/ui/native-select'
import { getEditMode, setEditMode, EDIT_MODES, type DefaultEditMode } from '@/lib/editPrefs'
import { palettes, swatchOf, type Palette } from '@/lib/palettes'
import { getVariety, setVariety } from '@/lib/homePrefs'
import { isPageWidth, PAGE_WIDTHS, setDefaultWidth, useDefaultWidth, widthName } from '@/lib/pageWidth'
import { getUploadOriginal, setUploadOriginal } from '@/lib/uploadPrefs'
import { getPeekClick, setPeekClick, type PeekClick } from '@/components/peek/usePeek'
import { useTheme } from '@/providers/theme'
import { saveAccountLanguage } from '@/api/client'
import { content, isLang, lang, languages, setLanguage, t } from '@/i18n'
import { currentPersonId } from '@/lib/currentPerson'
import { AppNotifySetting, BrowserNotifySetting } from '@/components/notifications/BrowserNotifySetting'
import { tn } from '@/i18n/notify'
import { ModeControl } from '@/components/layout/ModeControl'
import { OpenSourceLicenses } from '@/components/licenses/OpenSourceLicenses'
import { SettingsRow, SettingsRows, SettingsSection } from './SettingsParts'
import { SECTION_STACK_Y } from '@/lib/density'
import { inShell, noticesByShell } from '@/lib/shell'

// Per-browser preferences: how the app looks, the language, and two choices
// the editor reads. Nothing here goes to the server.

const paletteName = (p: Palette) => (p.id === 'default' ? t.prefs.paletteDefault : p.name)

// Each palette as a small card that shows its own colors in the mode that is
// showing, so the choice can be made by eye.
function PaletteControl() {
  const { palette, setPalette, dark } = useTheme()
  return (
    <div
      role="radiogroup"
      aria-label={t.prefs.palette}
      className="grid grid-cols-3 gap-2 @max-xl:grid-cols-2 @xl:w-[21rem]"
    >
      {palettes.map((p) => {
        const [bg, fg, accent] = swatchOf(p, dark ? 'dark' : 'light')
        const on = palette === p.id
        return (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={paletteName(p)}
            data-palette-option={p.id}
            onClick={() => setPalette(p.id)}
            className={`group flex flex-col gap-1.5 rounded-lg border p-1.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/50 ${on ? 'border-ring ring-2 ring-ring/40' : 'hover:border-ring/60'}`}
          >
            <span
              aria-hidden="true"
              className="flex h-9 items-center gap-1.5 rounded-md px-2 ring-1 ring-black/10"
              style={{ background: bg }}
            >
              <span className="text-[0.8rem] leading-none font-semibold" style={{ color: fg }}>
                Aa
              </span>
              <span className="ml-auto size-3 rounded-full" style={{ background: accent }} />
              <span className="size-3 rounded-full opacity-60" style={{ background: fg }} />
            </span>
            <span className="truncate px-0.5 text-xs">{paletteName(p)}</span>
          </button>
        )
      })}
    </div>
  )
}

export function PreferencesPanel() {
  // The two editor preferences live in storage the editor reads; the state here
  // only mirrors it for display.
  const [original, setOriginal] = useState(getUploadOriginal)
  const [mode, setMode] = useState<DefaultEditMode>(getEditMode)
  const [variety, setVarietyState] = useState(getVariety)
  const [peekClick, setPeekClickState] = useState<PeekClick>(getPeekClick)
  // Kept with the person's other preferences, so it follows them to their other devices (docs/api.md, "Page width").
  const pageWidth = useDefaultWidth()
  return (
    <div className={SECTION_STACK_Y}>
      <SettingsSection title={t.prefs.appearance}>
        <SettingsRows>
          <SettingsRow title={t.prefs.mode} help={t.prefs.modeHelp}>
            <ModeControl />
          </SettingsRow>
          <SettingsRow title={t.prefs.palette} help={t.prefs.paletteHelp}>
            <PaletteControl />
          </SettingsRow>
        </SettingsRows>
      </SettingsSection>

      <SettingsSection title={t.prefs.languageTitle}>
        <SettingsRows>
          <SettingsRow title={t.prefs.language} help={t.prefs.languageHelp} controlId="pref-language">
            <div className="w-44 @max-xl:w-full">
              <NativeSelect
                id="pref-language"
                value={content}
                onChange={(e) => {
                  if (isLang(e.target.value) && e.target.value !== lang)
                    setLanguage(e.target.value, () => saveAccountLanguage(e.target.value), currentPersonId() ?? '')
                }}
              >
                {languages.map((l) => (
                  <option key={l.code} value={l.code} lang={l.code}>
                    {l.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </SettingsRow>
        </SettingsRows>
      </SettingsSection>

      <SettingsSection title={t.prefs.editorTitle}>
        <SettingsRows>
          <SettingsRow
            inline
            title={t.prefs.uploadOriginal}
            help={t.prefs.uploadOriginalHelp}
            controlId="pref-original"
          >
            <Switch
              id="pref-original"
              checked={original}
              onCheckedChange={(on) => {
                setOriginal(on)
                setUploadOriginal(on)
              }}
            />
          </SettingsRow>
          <SettingsRow title={t.peek.clickTitle} help={t.peek.clickHelp} controlId="pref-peek-click">
            <div className="w-44 @max-xl:w-full">
              <NativeSelect
                id="pref-peek-click"
                value={peekClick}
                onChange={(e) => {
                  const next: PeekClick = e.target.value === 'peek' ? 'peek' : 'page'
                  setPeekClickState(next)
                  setPeekClick(next)
                }}
              >
                <option value="page">{t.peek.clickPage}</option>
                <option value="peek">{t.peek.clickPeek}</option>
              </NativeSelect>
            </div>
          </SettingsRow>
          <SettingsRow title={t.prefs.pageWidth} help={t.prefs.pageWidthHelp} controlId="pref-page-width">
            <div className="w-44 @max-xl:w-full">
              <NativeSelect
                id="pref-page-width"
                value={pageWidth}
                onChange={(e) => isPageWidth(e.target.value) && setDefaultWidth(e.target.value)}
              >
                {PAGE_WIDTHS.map((w) => (
                  <option key={w} value={w}>
                    {widthName(w)}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </SettingsRow>
          <SettingsRow title={t.prefs.editMode} help={t.prefs.editModeHelp} controlId="pref-edit-mode">
            <div className="w-44 @max-xl:w-full">
              <NativeSelect
                id="pref-edit-mode"
                value={mode}
                onChange={(e) => {
                  const next = e.target.value as DefaultEditMode
                  setMode(next)
                  setEditMode(next)
                }}
              >
                {EDIT_MODES.map((m) => (
                  <option key={m} value={m}>
                    {t.modes[m === 'rich' ? 'rich' : m === 'source' ? 'source' : 'split']}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </SettingsRow>
        </SettingsRows>
      </SettingsSection>

      {/* The web's notices are not for an app: its shell shows them, or nothing does. */}
      {(!inShell() || noticesByShell()) && (
        <SettingsSection title={tn.title}>
          <SettingsRows>{inShell() ? <AppNotifySetting /> : <BrowserNotifySetting />}</SettingsRows>
        </SettingsSection>
      )}

      <SettingsSection title={t.prefs.homeTitle}>
        <SettingsRows>
          <SettingsRow inline title={t.prefs.variety} help={t.prefs.varietyHelp} controlId="pref-variety">
            <Switch
              id="pref-variety"
              checked={variety}
              onCheckedChange={(on) => {
                setVarietyState(on)
                setVariety(on)
              }}
            />
          </SettingsRow>
        </SettingsRows>
      </SettingsSection>

      <OpenSourceLicenses />
    </div>
  )
}
