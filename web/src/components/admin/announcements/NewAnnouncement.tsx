import { useState } from 'react'
import { ChevronDown, Copy, File, Plus, RefreshCw, ShieldAlert, Wrench } from 'lucide-react'
import { useInfiniteAnnouncements } from '@/api/announcements'
import { LevelIcon } from '@/components/announcements/levels'
import { ErrorState } from '@/components/common'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Rows } from '@/components/ui/motion'
import { RowsSkeleton } from './RowsSkeleton'
import { tan } from '@/i18n/announcements'
import { ROW, ROW_LIST, ROW_ONE } from '@/lib/listRow'
import { useDebounced } from '@/lib/useDebounced'
import { conditionsShort } from './conditions'
import { useCreateAnnouncement, type Template } from './create'

const tm = tan.create
const TEMPLATES: { id: Template; Icon: typeof File }[] = [
  { id: 'blank', Icon: File },
  { id: 'maintenance', Icon: Wrench },
  { id: 'update', Icon: RefreshCw },
  { id: 'security', Icon: ShieldAlert },
]
const ITEM = 'min-h-10 gap-2.5 px-2.5 [&_svg]:text-muted-foreground'

// "New" is a menu: one press on what it is for, and its page opens.
export function NewAnnouncement() {
  const { busy, start, copy } = useCreateAnnouncement()
  const [copying, setCopying] = useState(false)
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button data-slot="announcement-new" busy={busy} />}>
          <Plus aria-hidden="true" />
          {tan.list.add}
          <ChevronDown aria-hidden="true" className="-mr-0.5 size-3.5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={10} className="min-w-56">
          {TEMPLATES.map(({ id, Icon }) => (
            <DropdownMenuItem key={id} data-template={id} className={ITEM} onClick={() => void start(id)}>
              <Icon aria-hidden="true" />
              {tm[id]}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem data-template="copy" className={ITEM} onClick={() => setCopying(true)}>
            <Copy aria-hidden="true" />
            {tm.copy}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <CopyDialog
        open={copying}
        onOpenChange={setCopying}
        onPick={(id) => {
          setCopying(false)
          void copy(id)
        }}
      />
    </>
  )
}

function CopyDialog({
  open,
  onOpenChange,
  onPick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onPick: (id: string) => void
}) {
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title={tm.copyTitle}
      description={tm.copyHelp}
      footer={
        <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
          {tm.cancel}
        </Button>
      }
    >
      <Earlier onPick={onPick} />
    </ResponsiveDialog>
  )
}

function Earlier({ onPick }: { onPick: (id: string) => void }) {
  const [typed, setTyped] = useState('')
  const q = useDebounced(typed.trim(), 300)
  const list = useInfiniteAnnouncements({ q, limit: 30 })
  const items = list.data?.pages.flatMap((p) => p.items) ?? []
  return (
    <div className="grid min-w-0 content-start gap-3 py-1 sm:min-h-72" data-slot="announcement-copy">
      <Input
        type="search"
        data-ghost-text=""
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        placeholder={tan.list.search}
        aria-label={tan.list.search}
        autoComplete="off"
      />
      {list.isPending ? (
        <RowsSkeleton />
      ) : list.isError && !list.data ? (
        <ErrorState error={list.error} message={tan.list.loadFailed} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <p className="pb-fade py-6 text-center text-sm text-muted-foreground">{tan.list.none}</p>
      ) : (
        <Rows className={`${ROW_LIST} -mx-2`}>
          {items.map((a) => (
            <li key={a.id}>
              <button
                type="button"
                data-copy={a.id}
                onClick={() => onPick(a.id)}
                className={`${ROW} ${ROW_ONE} w-full text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50`}
              >
                <LevelIcon kind={a.kind} color={a.color} />
                <span lang={a.lang} title={a.title} className="min-w-0 flex-1 truncate text-sm font-medium">
                  {a.title || tan.list.untitled}
                </span>
                <span className="max-w-[40%] shrink-0 truncate text-xs text-muted-foreground max-sm:hidden">
                  {conditionsShort(a.conditions)}
                </span>
              </button>
            </li>
          ))}
        </Rows>
      )}
      {list.hasNextPage && (
        <div className="flex justify-center">
          <Button
            type="button"
            variant="outline"
            size="sm"
            busy={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            {tan.list.more}
          </Button>
        </div>
      )}
    </div>
  )
}
