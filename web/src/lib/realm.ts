// Which frame an address belongs to: the app's, the administration's of the whole site, or of one organization. A move
// between two of them is a crossing (components/ui/motion, Crossover); a move inside one is not.

export const isAdminPath = (pathname: string) => /^\/admin(\/|$)/.test(pathname)

export function realmOf(pathname: string): string {
  if (!isAdminPath(pathname)) return 'app'
  const scope = /^\/admin\/t\/([^/]+)/.exec(pathname)?.[1]
  return scope ? `admin:${scope}` : 'admin'
}
