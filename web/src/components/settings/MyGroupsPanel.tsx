import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { LogOut, Plus, ShieldCheck, ShieldOff, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useAccount } from '@/api/hooks'
import {
  useMyGroup,
  useMyGroupAdd,
  useMyGroupPeople,
  useMyGroupRemove,
  useMyGroupSetAdmin,
  useMyGroupSpaces,
} from '@/api/myGroups'
import type { MyGroup } from '@/api/types'
import { AddPeopleDialog } from '@/components/people/AddPeopleDialog'
import { RowMenu } from '@/components/people/RowMenu'
import { FormMessage } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { BoxRowsSkeleton, PanelSkeleton, SectionSkeleton } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { HelpPopover } from '@/components/ui/list-toolbar'
import { NativeSelect } from '@/components/ui/native-select'
import { spaceRoleName } from '@/lib/roleNames'
import { useDebounced } from '@/lib/useDebounced'
import { t } from '@/i18n'
import { tg } from '@/i18n/groups'
import { tp } from '@/i18n/people'
import { SettingsSection } from './SettingsParts'
import { CARD_EDGE } from '@/lib/density'
import { Reveal, Rows, useOpening } from '@/components/ui/motion'

const ta = tg.admin
const tm = tg.mine

// What a refusal of a call about a group one administers means, in plain words.
function mineError(e: unknown): string {
  if (!(e instanceof ApiError)) return ta.failed
  switch (e.code) {
    case 'group_synced':
      return ta.errors.groupSynced
    case 'group_restricted':
      return ta.errors.restricted
    case 'user_not_found':
      return ta.errors.userNotFound
    case 'forbidden':
      return e.message || ta.errors.forbidden
    case 'not_found':
      return ta.errors.notFound
    default:
      return e.message || ta.failed
  }
}

// The groups the person administers (their account lists them with `admin`): the people of the one picked, with
// adding and removing, and the spaces it is in, read only.
export function MyGroupsPanel() {
  const account = useAccount()
  const mine = (account.data?.groups ?? []).filter((g) => g.admin)
  const [params, setParams] = useSearchParams()
  const picked = params.get('group') ?? ''
  const id = mine.some((g) => g.id === picked) ? picked : (mine[0]?.id ?? '')
  // From ten groups on the choice has a search; the one picked stays in it.
  const [find, setFind] = useState('')
  const q = find.trim().toLocaleLowerCase()
  const offered = mine.filter((g) => g.id === id || g.name.toLocaleLowerCase().includes(q))
  return (
    <SettingsSection title={tm.title} id="my-admin-groups-heading">
      {account.isPending ? (
        <PanelSkeleton />
      ) : mine.length === 0 ? null : (
        <>
          {mine.length > 1 && (
            <div className="grid max-w-sm gap-1.5">
              <Label htmlFor="my-group-pick" className="sr-only">
                {tm.pick}
              </Label>
              {mine.length >= 10 && (
                <Input
                  type="search"
                  className="min-h-11"
                  value={find}
                  onChange={(e) => setFind(e.target.value)}
                  placeholder={tg.account.search}
                  aria-label={tg.account.search}
                  autoComplete="off"
                />
              )}
              <NativeSelect
                id="my-group-pick"
                className="min-h-11"
                value={id}
                onChange={(e) => setParams({ group: e.target.value }, { replace: true })}
              >
                {offered.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
          <Picked id={id} chosen={mine.length > 1} />
        </>
      )}
    </SettingsSection>
  )
}

// Another group takes the place of the one before, also when it was read before.
function Picked({ id, chosen }: { id: string; chosen: boolean }) {
  const body = useOpening<HTMLDivElement>(id)
  return (
    <div ref={body}>
      <OneGroup key={id} id={id} chosen={chosen} />
    </div>
  )
}

// `chosen`: the choice above already says which group it is.
function OneGroup({ id, chosen }: { id: string; chosen: boolean }) {
  const group = useMyGroup(id)
  if (group.isPending) return <SectionSkeleton />
  if (group.isError && !group.data)
    return (
      <ErrorState
        error={group.error}
        message={t.fmt.labeled(tm.loadFailed, group.error.message)}
        onRetry={() => void group.refetch()}
      />
    )
  const g = group.data!
  return (
    <div className="grid gap-5">
      <div className="grid gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className={chosen ? 'sr-only' : 'min-w-0 text-base font-semibold break-words'}>{g.name}</h4>
          <Badge variant={g.source === 'synced' ? 'secondary' : 'outline'}>{tg.sourceNames[g.source]}</Badge>
        </div>
        {g.description && <p className="text-sm text-muted-foreground">{g.description}</p>}
        {/* Why nobody can be made an administrator here; where one can, the person's menu offers it. */}
        {!g.appoint && <p className="text-xs text-muted-foreground">{tm.appointOff}</p>}
        {g.source === 'synced' && <p className="text-xs text-muted-foreground">{tm.syncedNote}</p>}
      </div>
      <People group={g} />
      <Spaces group={g} />
    </div>
  )
}

function People({ group }: { group: MyGroup }) {
  const [text, setText] = useState('')
  const q = useDebounced(text.trim(), 300)
  const people = useMyGroupPeople(group.id, q)
  const add = useMyGroupAdd()
  const remove = useMyGroupRemove()
  const setAdmin = useMyGroupSetAdmin()
  const account = useAccount().data
  const [error, setError] = useState('')
  const [adding, setAdding] = useState(false)
  const items = people.data?.pages.flatMap((p) => p.items) ?? []
  const local = group.source === 'local'
  const run = async (fn: () => Promise<unknown>, done: string) => {
    setError('')
    try {
      await fn()
      toast.success(done)
    } catch (err) {
      setError(mineError(err))
    }
  }
  return (
    <section className="flex flex-col gap-3" aria-labelledby="my-group-people-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 id="my-group-people-heading" className="text-sm font-semibold">
          {ta.peopleTitle} <span className="font-normal text-muted-foreground tabular-nums">({group.people})</span>
        </h4>
        {local && (
          <Button type="button" onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" />
            {tp.add}
          </Button>
        )}
      </div>
      <Input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={ta.peopleSearch}
        aria-label={ta.peopleSearch}
        className="min-h-11 max-w-xs"
        autoComplete="off"
      />
      <Reveal open={!!error}>
        <FormMessage>{error}</FormMessage>
      </Reveal>
      {people.isPending ? (
        <BoxRowsSkeleton rows={Math.min(group.people, 8)} />
      ) : people.isError && !people.data ? (
        <ErrorState error={people.error} message={people.error.message} onRetry={() => void people.refetch()} />
      ) : (
        <>
          {/* What follows the words of a search is simply there. */}
          {items.length === 0 && (
            <p className={`text-sm text-muted-foreground ${q ? '' : 'pb-fade'}`}>
              {q ? ta.noPeopleMatch(q) : ta.noPeople}
            </p>
          )}
          <Rows className="divide-y divide-border/60 rounded-lg border empty:hidden">
            {items.map((p) => {
              const self = account?.user.id === p.userId
              const actions = []
              // Appointing is the organization's choice; stepping down is always allowed.
              if ((group.appoint && !self) || (self && p.admin))
                actions.push({
                  label: self ? tm.stepDown : p.admin ? ta.removeAdmin : ta.makeAdmin,
                  icon: p.admin ? <ShieldOff /> : <ShieldCheck />,
                  disabled: setAdmin.isPending,
                  onSelect: () =>
                    void run(
                      () => setAdmin.mutateAsync({ id: group.id, userId: p.userId, admin: !p.admin }),
                      self ? tm.steppedDown : p.admin ? ta.adminUnmarked(p.name) : ta.adminMarked(p.name),
                    ),
                })
              if (local)
                actions.push({
                  label: self ? tm.removeSelf : ta.removePerson,
                  icon: self ? <LogOut /> : <Trash2 />,
                  destructive: true,
                  disabled: remove.isPending,
                  onSelect: () =>
                    void run(
                      () => remove.mutateAsync({ id: group.id, userId: p.userId }),
                      self ? tm.left : ta.personRemoved(p.name),
                    ),
                })
              return (
                <li key={p.userId} className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 ${CARD_EDGE}`}>
                  <div className="min-w-0 flex-1 basis-40">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-medium">{p.name}</span>
                      {p.admin && <Badge variant="secondary">{ta.adminBadge}</Badge>}
                      {p.disabled && <Badge variant="outline">{ta.disabledUser}</Badge>}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">{p.username}</div>
                  </div>
                  <RowMenu label={t.fmt.labeled(tp.list.more, p.name)} actions={actions} />
                </li>
              )
            })}
          </Rows>
        </>
      )}
      {people.hasNextPage && (
        <div>
          <Button
            type="button"
            variant="outline"
            busy={people.isFetchingNextPage && ta.loadingMore}
            onClick={() => void people.fetchNextPage()}
          >
            {ta.loadMore}
          </Button>
        </div>
      )}
      {local && (
        <AddPeopleDialog
          open={adding}
          onOpenChange={setAdding}
          title={ta.addPeople}
          description={tm.addHelp}
          kind="people"
          excluded={new Set(items.map((p) => p.userId))}
          scope={{ group: group.id }}
          pick={async (picks) => {
            await add.mutateAsync({ id: group.id, userIds: picks.map((p) => p.id) })
          }}
        />
      )}
    </section>
  )
}

function Spaces({ group }: { group: MyGroup }) {
  const spaces = useMyGroupSpaces(group.id)
  const items = spaces.data?.pages.flatMap((p) => p.items) ?? []
  return (
    <section className="flex flex-col gap-2" aria-labelledby="my-group-spaces-heading">
      <div className="flex items-center gap-1">
        <h4 id="my-group-spaces-heading" className="text-sm font-semibold">
          {ta.spacesTitle} <span className="font-normal text-muted-foreground tabular-nums">({group.spaces})</span>
        </h4>
        {/* Why nothing here can be changed. */}
        <div className="relative z-10 -my-1.5 pointer-coarse:-my-2">
          <HelpPopover label={t.settingsUi.about(ta.spacesTitle)}>{tm.readOnlySpaces}</HelpPopover>
        </div>
      </div>
      {spaces.isPending ? (
        <BoxRowsSkeleton rows={Math.min(group.spaces, 8)} lines={1} />
      ) : spaces.isError && !spaces.data ? (
        <ErrorState error={spaces.error} message={spaces.error.message} onRetry={() => void spaces.refetch()} />
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{ta.noSpaces}</p>
      ) : (
        <Rows className="divide-y divide-border/60 rounded-lg border">
          {items.map((s) => (
            <li key={s.id} className={`flex items-center justify-between gap-3 px-3 py-2 text-sm ${CARD_EDGE}`}>
              <span className="min-w-0 truncate">{s.name}</span>
              <Badge variant="outline">{spaceRoleName(s.role, s.permissions, undefined, s.roleName)}</Badge>
            </li>
          ))}
        </Rows>
      )}
      {spaces.hasNextPage && (
        <div>
          <Button
            type="button"
            variant="outline"
            busy={spaces.isFetchingNextPage && ta.loadingMore}
            onClick={() => void spaces.fetchNextPage()}
          >
            {ta.loadMore}
          </Button>
        </div>
      )}
    </section>
  )
}
