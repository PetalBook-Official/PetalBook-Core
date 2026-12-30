// Which Git services a repository may be on, said by the address, and which of them each way of connecting works with.

import { GitBranch } from 'lucide-react'
import { BrandIcon } from '@/components/brand/BrandIcon'
import type { RemoteHost } from '@/api/types'
import { tgs } from '@/i18n/gitServices'
import { allowsHost, keptInFull, serviceOf, writesWithKey } from '@/lib/gitHosts'

type Providers = Parameters<typeof keptInFull>[2]

export function AcceptedServices({ hosts, providers = [] }: { hosts?: RemoteHost[]; providers?: Providers }) {
  const any = hosts?.some((h) => h.host === '*')
  if (!hosts?.length || any) return <p className="text-xs text-muted-foreground">{any ? tgs.any : tgs.unknown}</p>
  return (
    <div className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground" data-slot="accepted-services">
      <span>{tgs.accepted}</span>
      <ul className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {hosts.map(({ host }) => {
          const { name, brand } = serviceOf(host)
          return (
            <li key={host} className="inline-flex min-w-0 items-center gap-1">
              {/* A host without a brand mark has that of a repository, so none stands bare. */}
              {brand ? (
                <BrandIcon type={brand} className="size-3.5 shrink-0" />
              ) : (
                <GitBranch aria-hidden="true" className="size-3.5 shrink-0" />
              )}
              <span className="min-w-0 break-all">
                {name}
                {keptInFull(host, hosts, providers) && tgs.fullMark}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const WITH_TOKEN = ['github.com', 'gitlab.com', 'codeberg.org', 'bitbucket.org']

// The quiet line under the choice of the way. Services are named only as far as the site takes them.
export function WayServices({ way, hosts }: { way: 'ssh' | 'token' | 'github'; hosts?: RemoteHost[] }) {
  const taken = WITH_TOKEN.filter((h) => allowsHost(hosts, h))
  const names = (list: string[]) => list.map((h) => serviceOf(h).name).join(tgs.join)
  return (
    <p className="text-xs text-muted-foreground" data-slot="way-services">
      {way === 'github'
        ? tgs.githubOnly
        : way === 'token'
          ? tgs.token(names(taken))
          : tgs.ssh(names(taken.filter(writesWithKey)))}
      {way === 'ssh' && taken.includes('bitbucket.org') && tgs.readOnlyKeys}
    </p>
  )
}
