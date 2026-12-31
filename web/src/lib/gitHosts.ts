// The Git services of an address: which host it is on, what the site accepts (docs/api.md, `remoteHosts`), and what is
// known of each. Nothing here asks a server or a host anything.

import type { RemoteHost } from '@/api/types'

type Service = { name: string; brand?: 'github' | 'gitlab' | 'codeberg' }

// The services named by their own name. Any other host is named by itself.
const SERVICES: Record<string, Service> = {
  'github.com': { name: 'GitHub', brand: 'github' },
  'gitlab.com': { name: 'GitLab', brand: 'gitlab' },
  'codeberg.org': { name: 'Codeberg', brand: 'codeberg' },
  'bitbucket.org': { name: 'Bitbucket' },
}

// Where a deploy key can be allowed to write. (Bitbucket's access keys only read.)
const KEY_WRITES = ['github.com', 'gitlab.com', 'codeberg.org']

// Cannot send a file's contents on demand, so a copy of its repository is complete.
const NO_PARTIAL = ['git.sr.ht']

const normal = (host: string) =>
  host
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')

export const serviceOf = (host: string): Service => SERVICES[normal(host)] ?? { name: host }

export const writesWithKey = (host: string) => KEY_WRITES.includes(normal(host))

// The host of an address that is being typed, once it has ended (what follows it has begun); '' before that.
export function hostOfAddress(address: string): string {
  const s = address.trim()
  const url = /^(?:https|ssh):\/\/(?:[^/@\s]*@)?(\[[^\]\s]*\]|[^/:@\s[\]]+)(?::\d*)?\//i.exec(s)
  if (url) return normal(url[1])
  if (s.includes('://')) return ''
  const scp = /^([^@\s/:]+@)?([^:/@\s]+):/.exec(s)
  // Without a user name only a dotted name is taken for a host: "https:" is the start of another form.
  return scp && (scp[1] || scp[2].includes('.')) ? normal(scp[2]) : ''
}

// Whether the site takes repositories on the host. While the list is not known, nothing is refused here.
export const allowsHost = (list: RemoteHost[] | undefined, host: string) =>
  !list || list.some((h) => h.host === '*' || normal(h.host) === normal(host))

// Whether the server is known to keep a complete copy of a repository on the host: from what it has remembered of the
// hosts and of its providers, and of the services known not to offer it.
export function keptInFull(
  host: string,
  list: RemoteHost[] | undefined,
  providers: readonly { host: string; capabilities: { partialSync?: string } }[],
): boolean {
  if (!host) return false
  const same = (other: string) => normal(other.replace(/:\d+$/, '')) === normal(host)
  return (
    NO_PARTIAL.includes(normal(host)) ||
    !!list?.some((h) => h.partialSync === 'no' && same(h.host)) ||
    providers.some((p) => p.capabilities.partialSync === 'no' && same(p.host))
  )
}
