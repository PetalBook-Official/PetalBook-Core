// The way pages open for editing: rich text, the Markdown source, or both side
// by side. The editor remembers the last one used under this key; Settings
// changes the same value, so "the default" is simply what the editor will start
// with. Kept as a separate small reader so the settings dialog does not load the
// editor's code to show it.

export type DefaultEditMode = 'rich' | 'source' | 'split'
export const EDIT_MODE_KEY = 'pb.editor.mode'
export const EDIT_MODES: readonly DefaultEditMode[] = ['rich', 'source', 'split']

export function getEditMode(): DefaultEditMode {
  try {
    const v = localStorage.getItem(EDIT_MODE_KEY)
    return v === 'source' || v === 'split' ? v : 'rich'
  } catch {
    return 'rich'
  }
}

export function setEditMode(mode: DefaultEditMode) {
  try {
    localStorage.setItem(EDIT_MODE_KEY, mode)
  } catch {
    // Not stored; the choice lasts until the page is left.
  }
}

// Where the divider of the split view stands: the share of the width the Markdown source takes, as a number between
// 0 and 1. Personal, like the mode; 0.5 (the default) is stored as no value at all.
export const SPLIT_RATIO_KEY = 'pb.split.ratio'
export const SPLIT_DEFAULT = 0.5
// The narrowest a pane may be, in pixels (both panes stay usable); on a container too narrow for two of them, half.
export const SPLIT_MIN_PX = 280
// One arrow key press, and the same with Shift held.
export const SPLIT_STEP = 0.02
export const SPLIT_STEP_BIG = 0.1

// The ratio held to what the container's width allows: both panes at least `minPx` wide (or half, if the container is
// too narrow for that). Without a width (not measured yet) only 0..1 is enforced.
export function splitBounds(width: number, minPx = SPLIT_MIN_PX): { min: number; max: number } {
  if (!(width > 0)) return { min: 0, max: 1 }
  const min = Math.min(minPx / width, 0.5)
  return { min, max: 1 - min }
}

export function clampSplit(ratio: number, width: number, minPx = SPLIT_MIN_PX): number {
  const { min, max } = splitBounds(width, minPx)
  if (!Number.isFinite(ratio)) return SPLIT_DEFAULT
  return Math.min(max, Math.max(min, ratio))
}

export function getSplitRatio(): number {
  try {
    const raw = localStorage.getItem(SPLIT_RATIO_KEY)
    if (raw === null) return SPLIT_DEFAULT
    const v = Number(raw)
    // What the divider can store is anything it can stand at, so any share between 0 and 1 is read back; the width
    // it is shown in (clampSplit) decides what it comes to.
    return Number.isFinite(v) && v > 0 && v < 1 ? v : SPLIT_DEFAULT
  } catch {
    return SPLIT_DEFAULT
  }
}

export function setSplitRatio(ratio: number) {
  try {
    if (Math.abs(ratio - SPLIT_DEFAULT) < 0.0005) localStorage.removeItem(SPLIT_RATIO_KEY)
    else localStorage.setItem(SPLIT_RATIO_KEY, String(Math.round(ratio * 1000) / 1000))
  } catch {
    // Not stored; the divider stays where it is until the page is left.
  }
}
