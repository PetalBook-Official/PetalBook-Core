// Which folders of the sidebar the person opened by hand, kept per space in this browser: an ordered list of folder
// paths (the top level is ""), oldest first, so the most recent MAX are kept whatever the names are. The paths the
// space no longer has are dropped when its folders are known. Closing a folder forgets it: a folder is open here only
// because it was opened. Storage can be blocked, so every access is guarded.
const MAX = 200

export type OpenState = string[]

const keyOf = (space: string) => `pb.folders.open.${space}`

export function loadOpen(space: string): OpenState {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(keyOf(space)) ?? 'null')
    if (!Array.isArray(raw)) return []
    const paths = raw.filter((p): p is string => typeof p === 'string')
    return [...new Set(paths)].slice(-MAX)
  } catch {
    return []
  }
}

export function saveOpen(space: string, state: OpenState): void {
  try {
    if (state.length === 0) localStorage.removeItem(keyOf(space))
    else localStorage.setItem(keyOf(space), JSON.stringify(state))
  } catch {
    // Storage blocked: the choice just lasts for this session.
  }
}

// `state` with `path` opened (as the most recent) or forgotten (closed); the oldest go past MAX.
export function setOpen(state: OpenState, path: string, open: boolean): OpenState {
  const rest = state.filter((p) => p !== path)
  return open ? [...rest, path].slice(-MAX) : rest
}

// `state` without the paths that are not in `known`; the same list when nothing is dropped.
export function pruneOpen(state: OpenState, known: ReadonlySet<string>): OpenState {
  const kept = state.filter((p) => known.has(p))
  return kept.length === state.length ? state : kept
}
