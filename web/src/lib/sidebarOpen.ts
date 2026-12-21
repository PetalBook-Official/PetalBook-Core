// Which folders of the sidebar the person opened or closed by hand, kept per space in this browser. Only folder paths
// are kept (the top level is ""), at most MAX of them, and the paths the space no longer has are dropped when its
// folders are known. Storage can be blocked, so every access is guarded.
const MAX = 200

export type OpenState = Record<string, boolean>

const keyOf = (space: string) => `pb.folders.open.${space}`

export function loadOpen(space: string): OpenState {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(keyOf(space)) ?? 'null')
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
    const out: OpenState = {}
    for (const [path, v] of Object.entries(raw)) {
      if (typeof v === 'boolean' && Object.keys(out).length < MAX) out[path] = v
    }
    return out
  } catch {
    return {}
  }
}

export function saveOpen(space: string, state: OpenState): void {
  try {
    const keys = Object.keys(state)
    if (keys.length === 0) localStorage.removeItem(keyOf(space))
    else localStorage.setItem(keyOf(space), JSON.stringify(state))
  } catch {
    // Storage blocked: the choice just lasts for this session.
  }
}

// `state` without the paths that are not in `known`; the same object when nothing is dropped. Also bounded to MAX.
export function pruneOpen(state: OpenState, known: ReadonlySet<string>): OpenState {
  const kept = Object.entries(state).filter(([path]) => known.has(path))
  if (kept.length === Object.keys(state).length && kept.length <= MAX) return state
  return Object.fromEntries(kept.slice(0, MAX))
}
