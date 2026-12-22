// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SettingsRow } from './SettingsParts'

const classes = (inline: boolean) => {
  const box = document.createElement('div')
  box.innerHTML = renderToStaticMarkup(
    <SettingsRow title="Name" help="Help" inline={inline}>
      <input type="checkbox" />
    </SettingsRow>,
  )
  return box.querySelector('[data-slot="settings-row"]')!.className.split(/\s+/)
}

describe('the gap of a settings row on a phone', () => {
  it('is 16 px beside a small control, and the small gap of a stacked row is not set there (it would win)', () => {
    expect(classes(true)).toContain('pointer-coarse:gap-4')
    expect(classes(true).filter((c) => c.startsWith('phone:') && c.includes('gap'))).toEqual([])
  })
  it('is 6 px between the words and a control under them', () => {
    expect(classes(false)).toContain('phone:@max-xl:gap-1.5')
    expect(classes(false)).not.toContain('pointer-coarse:gap-4')
  })
})
