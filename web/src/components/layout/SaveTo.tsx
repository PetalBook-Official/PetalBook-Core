// "Save to": where shared content goes (docs/design/apps.md §7.11), with what is to be said of that place, and the list
// of a space's folders with a search.

import { useId, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Folder, Inbox } from 'lucide-react'
import { spaceApi } from '@/api/client'
import { keys } from '@/api/hooks'
import type { SpaceInfo } from '@/api/types'
import { ErrorState } from '@/components/common'
import { Label } from '@/components/ui/label'
import { ListEnd, ListSearch, useLongList } from '@/components/ui/long-list'
import { NativeSelect } from '@/components/ui/native-select'
import { PageLinesSkeleton } from '@/components/skeletons'
import { open, remembered, sameTo, type Places } from '@/lib/shareTo'
import type { ShareTo } from '@/lib/shell'
import { tsi } from '@/i18n/sharedIn'

const CHOOSE = 'choose'

/** What a destination is called. */
export function placeName(to: ShareTo, spaces: SpaceInfo[]): string {
  if (to.kind === 'drop') return tsi.drop
  const name = spaces.find((s) => s.id === to.space)?.name ?? ''
  if (to.folder === undefined) return tsi.inbox(name)
  return to.folder === '' ? name : tsi.folder(name, to.folder)
}

export function SaveTo({
  value,
  onChange,
  onChooseFolder,
  places,
  person,
  disabled,
}: {
  value: ShareTo | undefined
  onChange: (to: ShareTo) => void
  onChooseFolder: () => void
  places: Places
  person: string | null
  disabled: boolean
}) {
  const id = useId()
  const spaces = open(places.spaces)
  const folders: ShareTo[] = [
    ...(value?.kind === 'space' && value.folder !== undefined ? [value] : []),
    ...(remembered(person).folders ?? []).map((f) => ({ kind: 'space' as const, ...f })),
  ]
  const all: ShareTo[] = [
    ...(places.drop ? [{ kind: 'drop' as const }] : []),
    ...spaces.map((s) => ({ kind: 'space' as const, space: s.id })),
    ...folders.filter(
      (to, i) =>
        to.kind === 'space' && spaces.some((s) => s.id === to.space) && folders.findIndex((x) => sameTo(x, to)) === i,
    ),
  ]
  // A place that is not to be had any more is still shown as what was chosen.
  if (value && !all.some((to) => sameTo(to, value))) all.push(value)
  const chosen = all.findIndex((to) => sameTo(to, value))
  const space = value?.kind === 'space' ? places.spaces.find((s) => s.id === value.space) : undefined
  const days = places.drop?.days
  const hint =
    value?.kind === 'drop'
      ? days === undefined
        ? tsi.deletedLater
        : days === 0
          ? tsi.notDeleted
          : tsi.deletedAfter(days)
      : space && (!space.personal || space.openTo)
        ? tsi.members
        : ''
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-slot="save-to">
      <Label htmlFor={id}>{tsi.saveTo}</Label>
      <NativeSelect
        id={id}
        className="h-11"
        disabled={disabled}
        value={chosen < 0 ? '' : String(chosen)}
        onChange={(e) => {
          if (e.target.value === CHOOSE) onChooseFolder()
          else if (all[Number(e.target.value)]) onChange(all[Number(e.target.value)])
        }}
      >
        {chosen < 0 && <option value="" disabled />}
        {all.map((to, i) => (
          <option key={i} value={i}>
            {placeName(to, places.spaces)}
          </option>
        ))}
        {spaces.length > 0 && <option value={CHOOSE}>{tsi.chooseFolder}</option>}
      </NativeSelect>
      <p className="text-xs text-muted-foreground" data-slot="save-to-hint">
        {hint}
      </p>
    </div>
  )
}

const ROW =
  'flex min-h-11 w-full min-w-0 items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50'

export function FolderChoice({
  places,
  value,
  onChoose,
}: {
  places: Places
  value: ShareTo | undefined
  onChoose: (to: ShareTo) => void
}) {
  const id = useId()
  const spaces = open(places.spaces)
  const [space, setSpace] = useState(() => {
    const at = value?.kind === 'space' ? value.space : undefined
    return spaces.find((s) => s.id === at)?.id ?? spaces.find((s) => s.personal)?.id ?? spaces[0]?.id ?? ''
  })
  const tree = useQuery({
    queryKey: keys.tree(space),
    queryFn: ({ signal }) => spaceApi(space).tree(signal),
    enabled: space !== '',
  })
  const current = spaces.find((s) => s.id === space)
  const paths = (tree.data?.folders ?? []).map((f) => f.path).filter((path) => path !== '' && path !== current?.inbox)
  const list = useLongList(paths, (path) => path, { first: 50, step: 100 })
  const to = (folder?: string): ShareTo => ({ kind: 'space', space, ...(folder !== undefined && { folder }) })
  return (
    <div className="flex min-w-0 flex-col gap-2" data-slot="folder-choice">
      {spaces.length > 1 && (
        <div className="flex min-w-0 flex-col gap-1.5">
          <Label htmlFor={id}>{tsi.folders.space}</Label>
          <NativeSelect id={id} className="h-11" value={space} onChange={(e) => setSpace(e.target.value)}>
            {spaces.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      )}
      {list.search && (
        <ListSearch value={list.query} onChange={list.setQuery} label={tsi.folders.search} className="sm:max-w-none" />
      )}
      {list.query === '' && current && (
        <ul className="flex min-w-0 flex-col">
          <li>
            <button type="button" className={ROW} onClick={() => onChoose(to())}>
              <Inbox aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 wrap-anywhere">{tsi.inbox(current.name)}</span>
            </button>
          </li>
          <li>
            <button type="button" className={ROW} onClick={() => onChoose(to(''))}>
              <Folder aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 wrap-anywhere">{current.name}</span>
            </button>
          </li>
        </ul>
      )}
      {tree.isPending && space !== '' ? (
        <PageLinesSkeleton rows={3} />
      ) : tree.isError && !tree.data ? (
        <ErrorState error={tree.error} message={tsi.folders.failed} onRetry={() => void tree.refetch()} />
      ) : (
        <ul className="flex min-w-0 flex-col">
          {list.shown.map((path) => (
            <li key={path}>
              <button type="button" className={ROW} onClick={() => onChoose(to(path))}>
                <Folder aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 wrap-anywhere">{path}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {list.none && <p className="pb-fade text-sm text-muted-foreground">{tsi.folders.none}</p>}
      {!list.none && <ListEnd none={false} next={list.next} onMore={list.showMore} />}
    </div>
  )
}
