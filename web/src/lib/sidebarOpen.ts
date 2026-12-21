// Which folders of the sidebar the person opened by hand, kept per space in this browser. Only folder paths are kept
// (the top level is ""), the most recent MAX of them, and the paths the space no longer has are dropped when its
// folders are known. Closing a folder forgets it: a folder is open here only because it was opened. Storage can be
// blocked, so every access is guarded.
const MAX = 200

export type OpenState = Record<string, boolean>

const keyOf = (space: string) => `pb.folders.open.${space}`

export function loadOpen(space: string): OpenState {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(keyOf(space)) ?? 'null')
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
    // Written oldest first, so the end is what was opened last.
    const opened = Object.entries(raw)
      .filter(([, v]) => v === true)
      .slice(-MAX)
    return Object.fromEntries(opened)
  } catch {
    return {}
  }
}

export function saveOpen(space: string, state: OpenState): void {
  try {
    if (Object.keys(state).length === 0) localStorage.removeItem(keyOf(space))
    else localStorage.setItem(keyOf(space), JSON.stringify(state))
  } catch {
    // Storage blocked: the choice just lasts for this session.
  }
}

// `state` with `path` opened (as the most recent) or forgotten (closed); the oldest go past MAX.
export function setOpen(state: OpenState, path: string, open: boolean): OpenState {
  const rest = Object.fromEntries(Object.entries(state).filter(([p]) => p !== path))
  if (!open) return rest
  return Object.fromEntries(Object.entries({ ...rest, [path]: true }).slice(-MAX))
}

// `state` without the paths that are not in `known`; the same object when nothing is dropped.
export function pruneOpen(state: OpenState, known: ReadonlySet<string>): OpenState {
  const kept = Object.entries(state).filter(([path]) => known.has(path))
  return kept.length === Object.keys(state).length ? state : Object.fromEntries(kept)
}
