// Icons grow with the words beside them. Android's web view makes all text as large as the system says and leaves every
// length in the page alone, so an icon would stay as small as it was beside words of twice its size. How much larger text
// comes out is measured on a line of 16 px, and icons.css draws the icons larger by it.
import { inPhoneApp } from './shell'

const PX = 16
// The buttons they stand in are of one size: past this an icon would fill its own.
export const MOST = 1.5

export const iconZoom = (line: number) => Math.min(MOST, Math.max(1, Math.round((line / PX) * 100) / 100))

export function installIconSize() {
  if (!inPhoneApp()) return
  const line = document.createElement('div')
  line.setAttribute('aria-hidden', 'true')
  line.dataset.textSize = ''
  line.style.cssText = `position:absolute;top:0;left:0;visibility:hidden;pointer-events:none;font-size:${PX}px;line-height:1`
  line.textContent = 'x'
  document.body.append(line)
  const measure = () => {
    const { style } = document.documentElement
    const zoom = iconZoom(line.getBoundingClientRect().height)
    if (zoom > 1) style.setProperty('--icon-zoom', String(zoom))
    else style.removeProperty('--icon-zoom')
    document.documentElement.toggleAttribute('data-large-icons', zoom > 1)
  }
  measure()
  // The size can be changed while the app is open.
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(measure).observe(line)
}
