// Whether the console's sidebar starts folded.

export const COLLAPSED_KEY = 'pb.admin.collapsed'

// Whether the sidebar starts collapsed: what the administrator chose (kept in this browser only), else on a tablet (under
// 1024 wide) it starts collapsed so the page has the room.
export function startCollapsed(): boolean {
  try {
    const saved = localStorage.getItem(COLLAPSED_KEY)
    if (saved === '1' || saved === '0') return saved === '1'
  } catch {
    // Not kept; the width decides.
  }
  return typeof window !== 'undefined' && window.innerWidth > 0 && window.innerWidth < 1024
}
