// Choosing a repository from what a connected platform lists.

import { useState } from 'react'
import { useConnectionOwners, useConnectionRepos } from '@/api/hooks'
import { PanelSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Reveal, Rows } from '@/components/ui/motion'
import { NativeSelect } from '@/components/ui/native-select'
import { t } from '@/i18n'
import { tg } from '@/i18n/github'
import { CARD_EDGE } from '@/lib/density'

// An account to look in, then its repositories a page (one call to the platform) at a
// time, filtered by what has been loaded: the platform cannot filter by name. Choosing
// one fills in the address; typing owner/name there works as well. `throughApp` leaves out what only the person's own
// connection reaches.
export function RepoPicker({
  provider,
  throughApp = false,
  onPick,
}: {
  provider: string
  throughApp?: boolean
  onPick: (fullName: string) => void
}) {
  const [open, setOpen] = useState(false)
  const owners = useConnectionOwners(provider, open)
  const list = (owners.data?.pages.flatMap((p) => p.items) ?? []).filter(
    (o) => !throughApp || o.installationId !== null,
  )
  const [login, setLogin] = useState('')
  const chosen = list.find((o) => o.login === login) ?? list[0]
  const which = chosen
    ? chosen.installationId !== null
      ? { installation: chosen.installationId }
      : { mine: true as const }
    : null
  const repos = useConnectionRepos(provider, open ? which : null)
  const [filter, setFilter] = useState('')
  const items = (repos.data?.pages.flatMap((p) => p.items) ?? []).filter((r) =>
    r.fullName.toLowerCase().includes(filter.trim().toLowerCase()),
  )
  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button type="button" variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? tg.sync.hidePicker : tg.sync.showPicker}
        </Button>
      </div>
      <Reveal open={open}>
        {open && (
          <div className={`grid min-w-0 grid-cols-1 gap-2 rounded-lg border p-3 ${CARD_EDGE}`}>
            {owners.isPending ? (
              <PanelSkeleton />
            ) : list.length === 0 ? (
              <p className="text-sm text-muted-foreground">{tg.sync.noOwners}</p>
            ) : (
              <>
                <NativeSelect
                  aria-label={tg.sync.pickOwner}
                  value={chosen?.login ?? ''}
                  onChange={(e) => setLogin(e.target.value)}
                >
                  {list.map((o) => (
                    <option key={o.login} value={o.login}>
                      {o.login}
                    </option>
                  ))}
                </NativeSelect>
                {owners.hasNextPage && (
                  <div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={owners.isFetchingNextPage}
                      onClick={() => void owners.fetchNextPage()}
                    >
                      {tg.newSpace.moreOwners}
                    </Button>
                  </div>
                )}
                <Input
                  aria-label={tg.sync.filter}
                  placeholder={tg.sync.filter}
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  className="w-full min-w-0"
                  autoComplete="off"
                />
                {repos.isPending ? (
                  <PanelSkeleton />
                ) : repos.isError ? (
                  <p role="alert" className="text-sm text-destructive break-words">
                    {t.fmt.labeled(tg.sync.reposFailed, repos.error.message)}
                  </p>
                ) : items.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{tg.sync.noRepos}</p>
                ) : (
                  <Rows className="max-h-56 overflow-y-auto rounded-md border">
                    {items.map((r) => (
                      <li key={r.id}>
                        <button
                          type="button"
                          className="flex w-full min-w-0 flex-wrap items-center gap-x-2 px-3 py-1.5 text-left text-sm break-all hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none"
                          onClick={() => onPick(r.fullName)}
                        >
                          {r.fullName}
                          <span className="text-xs text-muted-foreground">
                            {r.private ? tg.sync.private : tg.sync.public}
                          </span>
                          {!r.canPush && <span className="text-xs text-warning">{tg.sync.readOnly}</span>}
                        </button>
                      </li>
                    ))}
                  </Rows>
                )}
                {repos.hasNextPage && (
                  <div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      busy={repos.isFetchingNextPage && tg.sync.moreRepos}
                      onClick={() => void repos.fetchNextPage()}
                    >
                      {tg.sync.moreRepos}
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </Reveal>
    </div>
  )
}
