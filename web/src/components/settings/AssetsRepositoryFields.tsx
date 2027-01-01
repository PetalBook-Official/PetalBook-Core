// Which repository the attachments go to, and how the server signs in to it: through an account on a connected
// platform, or with an address and a token. Only what the rule in force accepts is offered (docs/api.md,
// "Attachments on their own"): where it names a platform, that is an account there and nothing else.

import { Link } from 'react-router'
import { useActiveSpace, useConnections } from '@/api/hooks'
import type { AssetsRemote, ConnectAssetsInput, Provider } from '@/api/types'
import { Field } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { PanelSkeleton } from '@/components/skeletons'
import { NativeSelect } from '@/components/ui/native-select'
import { Segmented } from '@/components/ui/segmented'
import { tor } from '@/i18n/ownRepo'
import { currentTenantId, HOME_TENANT } from '@/lib/currentTenant'
import { allowsHost, hostOfAddress } from '@/lib/gitHosts'
import { useKept } from '@/lib/kept'
import { RepoPicker } from './RepoPicker'
import { settingsPath } from './sections'
import { useSettingsLink } from '@/components/settings/useSettings'

// A platform's host as an address is compared with it: without a port.
const bare = (host: string) => host.toLowerCase().replace(/:\d+$/, '')

// owner/name of an address on the platform, or of owner/name itself; null for anything else. The owner may be a path
// of groups.
export function repositoryOn(host: string, typed: string): { owner: string; name: string } | null {
  const s = typed.trim()
  const at = hostOfAddress(s)
  if (at && at !== bare(host)) return null
  const path = at ? s.replace(/^\w+:\/\/[^/]+\//, '').replace(/^[^/:]+:/, '') : s
  const parts = path
    .replace(/\/$/, '')
    .replace(/\.git$/, '')
    .split('/')
  // A host typed without the scheme.
  if (parts.length > 2 && bare(parts[0]!) === bare(host)) parts.shift()
  if (parts.length < 2 || !parts.every((p) => /^[\w.-]+$/.test(p) && !/^\.+$/.test(p))) return null
  return { owner: parts.slice(0, -1).join('/'), name: parts.at(-1)! }
}

// An organization's space is connected through the app the organization installed, never through a person's account.
const inOrganization = () => (currentTenantId() ?? HOME_TENANT) !== HOME_TENANT

// The server can list its repositories for this space.
const usable = (p: Provider) => (inOrganization() ? !!p.app : p.connection?.state === 'ok')

/** The fields, what they add up to, and what is wrong with them. `form` names it among what is kept as typed. */
export function useAssetsRepository({
  space,
  form,
  token,
  current,
}: {
  space: string
  form: string
  token: string
  current: AssetsRemote | null
}) {
  const { spaces } = useActiveSpace()
  const storage = spaces.find((s) => s.id === space)?.storage
  const required = storage?.assetsRequired ?? storage?.assetsRemote?.required ?? 'any'
  const connections = useConnections()
  const hosts = connections.data?.remoteHosts
  const named = required !== 'any'
  const platforms = (connections.data?.providers ?? []).filter(
    (p) =>
      p.type !== 'git' &&
      p.configured &&
      allowsHost(hosts, bare(p.host)) &&
      (!inOrganization() || p.app) &&
      (!named || p.id === required),
  )
  const [chosenWay, setWay] = useKept<'' | 'account' | 'address'>(`${form}way`, '')
  const [chosenPlatform, setPlatform] = useKept(`${form}platform`, '')
  const [typedRepo, setRepo] = useKept<string | null>(`${form}repo`, null)
  const [url, setUrl] = useKept(`${form}url`, '')
  const way = named
    ? 'account'
    : platforms.length === 0
      ? 'address'
      : chosenWay || (platforms.some(usable) ? 'account' : 'address')
  const platform = platforms.find((p) => p.id === chosenPlatform) ?? platforms.find(usable) ?? platforms[0]
  // The one the space has can stay: only the way of signing in to it changes. It is proposed where that is what is
  // wrong with it.
  const own =
    current && platform && hostOfAddress(current.url) === bare(platform.host)
      ? repositoryOn(platform.host, current.url)
      : null
  const ownName = own ? `${own.owner}/${own.name}` : ''
  const repo =
    typedRepo ??
    (named && current && (current.credential.type !== 'connection' || current.state === 'error') ? ownName : '')
  const at = platform ? repositoryOn(platform.host, repo) : null
  const input: ConnectAssetsInput | null =
    way === 'account'
      ? platform && usable(platform) && at
        ? { sync: { provider: platform.id, ...at, create: false } }
        : null
      : url.trim()
        ? { url: url.trim(), credential: { type: 'token', ...(token ? { token } : {}) } }
        : null
  return {
    connections,
    named,
    platforms,
    platform,
    way,
    setWay,
    setPlatform,
    repo,
    setRepo,
    wrong: way === 'account' && repo.trim() !== '' && !at,
    // The repository the space has already: no file is moved.
    same: way === 'account' && !!at && !!own && ownName.toLowerCase() === `${at.owner}/${at.name}`.toLowerCase(),
    url,
    setUrl,
    input,
    reset: () => (setWay(''), setPlatform(''), setRepo(null), setUrl('')),
  }
}
export type AssetsRepository = ReturnType<typeof useAssetsRepository>

export function AssetsRepositoryFields({
  f,
  token,
  setToken,
}: {
  f: AssetsRepository
  token: string
  setToken: (token: string) => void
}) {
  const a = tor.assets
  const { state } = useSettingsLink()
  if (f.connections.isPending) return <PanelSkeleton />
  if (f.connections.isError && f.named)
    return (
      <ErrorState
        error={f.connections.error}
        message={tor.move.accountsFailed}
        onRetry={() => void f.connections.refetch()}
      />
    )
  const p = f.platform
  return (
    <div className="grid min-w-0 gap-3" data-slot="assets-repository">
      {!f.named && f.platforms.length > 0 && (
        <Segmented
          label={a.way}
          value={f.way}
          onChange={(w) => f.setWay(w as 'account' | 'address')}
          options={[
            { value: 'account', label: a.byAccount },
            { value: 'address', label: a.byAddress },
          ]}
        />
      )}
      {f.way === 'address' ? (
        <>
          <Field
            label={a.address}
            value={f.url}
            onChange={(e) => f.setUrl(e.target.value)}
            placeholder="https://github.com/owner/notes-assets.git"
            autoComplete="off"
            spellCheck={false}
          />
          <Field
            label={a.token}
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            autoComplete="off"
          />
        </>
      ) : !p ? (
        <p className="text-sm text-muted-foreground">{a.noPlatform}</p>
      ) : (
        <>
          {f.named && <p className="text-sm text-muted-foreground">{a.onlyOn(p.name)}</p>}
          {f.platforms.length > 1 && (
            <label className="grid gap-1.5 text-sm font-medium">
              {a.platform}
              <NativeSelect value={p.id} onChange={(e) => (f.setPlatform(e.target.value), f.setRepo(null))}>
                {f.platforms.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
          )}
          {usable(p) ? (
            <>
              <Field
                label={a.repository}
                value={f.repo}
                onChange={(e) => f.setRepo(e.target.value)}
                placeholder="owner/notes-assets"
                error={f.wrong ? a.wrongRepository(p.name) : undefined}
                help={f.same ? a.sameRepository : undefined}
                autoComplete="off"
                spellCheck={false}
              />
              <RepoPicker key={p.id} provider={p.id} throughApp={inOrganization()} onPick={f.setRepo} />
            </>
          ) : (
            <p className="text-sm">
              {a.needAccount(p.name)}{' '}
              <Link to={settingsPath('connections')} state={state} replace className="underline underline-offset-4">
                {a.openAccounts}
              </Link>
            </p>
          )}
        </>
      )}
    </div>
  )
}
