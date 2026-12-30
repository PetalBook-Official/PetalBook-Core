import { useState } from 'react'
import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { isLinksConflict, LinkGone, useChangeLinks, useSiteLinkList, type LinksChange } from '@/api/siteLinks'
import type { AdminSiteLink, SiteLinks } from '@/api/types'
import { ErrorState } from '@/components/common'
import { LinkIcon } from '@/components/links/LinkIcon'
import { AddButton } from '@/components/people/FormDialog'
import { ListSkeleton } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { Reveal, Rows } from '@/components/ui/motion'
import { SortHandle, SortLive, sortStateClass, useSortable, type Sorting } from '@/components/views/sortable'
import { failureText } from '@/lib/failure'
import { addressShown } from '@/lib/linkAddress'
import { LINK_PLACES } from '@/lib/linkPlaces'
import { ROW, ROW_ICON, ROW_LINK, ROW_LIST, ROW_LIST_OUT, ROW_SECOND, ROW_TITLE, ROW_TWO } from '@/lib/listRow'
import { arrangeBy } from '@/lib/manualOrder'
import { linkName } from '@/lib/siteLinks'
import { t } from '@/i18n'
import { tsl } from '@/i18n/siteLinks'
import { AdminPageActions } from '../AdminPageHeader'
import { ConfirmAction } from '../announcements/ConfirmAction'
import { RowActionsMenu } from '../RowActionsMenu'
import { LinkDialog } from './LinkDialog'
import { newLink } from './linkForm'

const tr = tsl.row

const why = (e: unknown): string =>
  e instanceof LinkGone ? tsl.problems.gone : isLinksConflict(e) ? tsl.problems.conflict : failureText(e)

// The links of the site (docs/api.md, "Links"): one list in the order the menus have, the built-in two among the
// administrators' own. Every change is saved as it is made.
export function LinksPanel() {
  const list = useSiteLinkList()
  if (list.isPending) return <ListSkeleton rows={5} toolbar={false} />
  if (list.isError && !list.data)
    return <ErrorState error={list.error} message={tsl.loadFailed} onRetry={() => void list.refetch()} />
  return <List data={list.data} />
}

function List({ data }: { data: SiteLinks }) {
  const change = useChangeLinks()
  // The dialog keeps its link while it closes; `turn` makes each opening a new one.
  const [editing, setEditing] = useState<{ link: AdminSiteLink; open: boolean; turn: number } | null>(null)
  const [removing, setRemoving] = useState<AdminSiteLink | null>(null)
  // The order that was asked for, until the server has it.
  const [pending, setPending] = useState<string[] | null>(null)
  const links = arrangeBy(data.links, pending)
  const edit = (link: AdminSiteLink) => setEditing((e) => ({ link, open: true, turn: (e?.turn ?? 0) + 1 }))
  const full = data.links.filter((l) => l.kind === 'own').length >= data.max

  const save = async (next: LinksChange, failed: string) => {
    try {
      await change.mutateAsync(next)
    } catch (e) {
      toast.error(t.fmt.labeled(failed, why(e) || failed))
    }
  }
  const sorting = useSortable({
    ids: links.map((l) => l.id),
    enabled: true,
    nameOf: (id) => {
      const l = links.find((x) => x.id === id)
      return l ? linkName(l) : ''
    },
    onChange: (seq) => {
      if (change.isPending || pending !== null) return
      setPending(seq)
      void save((now) => arrangeBy(now, seq), tsl.problems.moveFailed).finally(() => setPending(null))
    },
  })
  const turn = ({ id, on }: AdminSiteLink) =>
    void save(
      (now) => (now.some((l) => l.id === id) ? now.map((l) => (l.id === id ? { ...l, on: !on } : l)) : null),
      tsl.problems.failed,
    )
  const remove = async ({ id }: AdminSiteLink) => {
    try {
      await change.mutateAsync((now) => now.filter((l) => l.id !== id))
    } catch (e) {
      throw new Error(why(e), { cause: e })
    }
  }

  return (
    <div className="flex max-w-3xl min-w-0 flex-col gap-3" data-slot="site-links">
      <AdminPageActions>
        <AddButton disabled={full} onClick={() => edit(newLink())}>
          {tsl.add}
        </AddButton>
      </AdminPageActions>
      <Reveal open={full}>
        <p className="text-sm text-muted-foreground" data-slot="links-full">
          {tsl.full(data.max)}
        </p>
      </Reveal>
      <Rows still={sorting.dragging !== null} aria-label={tsl.title} className={`${ROW_LIST} ${ROW_LIST_OUT}`}>
        {links.map((l) => (
          <LinkRow
            key={l.id}
            link={l}
            sorting={sorting}
            busy={change.isPending}
            onEdit={() => edit(l)}
            onTurn={() => turn(l)}
            onRemove={() => setRemoving(l)}
          />
        ))}
      </Rows>
      <SortLive text={sorting.said} />
      {editing && (
        <LinkDialog
          key={editing.turn}
          link={editing.link}
          open={editing.open}
          onOpenChange={(open) => setEditing((e) => e && { ...e, open })}
        />
      )}
      {removing && (
        <ConfirmAction
          title={tsl.remove.title(linkName(removing))}
          text={tsl.remove.text}
          confirm={tsl.remove.confirm}
          run={async () => {
            await remove(removing)
            toast.success(tsl.done.removed(linkName(removing)))
          }}
          onClose={() => setRemoving(null)}
        />
      )}
    </div>
  )
}

function LinkRow({
  link,
  sorting,
  busy,
  onEdit,
  onTurn,
  onRemove,
}: {
  link: AdminSiteLink
  sorting: Sorting
  busy: boolean
  onEdit: () => void
  onTurn: () => void
  onRemove: () => void
}) {
  const { id, kind, url, on, places } = link
  const own = kind === 'own'
  const name = linkName(link)
  const at = sorting.index(id)
  // What is not shown to anybody stands back.
  const hidden = !on || (kind === 'help' && url === '')
  const where = url ? addressShown(url) : kind === 'help' ? tr.noHelp : tr.builtInRules
  const shownIn =
    LINK_PLACES.filter((p) => places[p])
      .map((p) => tr.places[p])
      .join(' · ') || (kind === 'rules' ? tr.signUpOnly : tr.nowhere)
  return (
    <li {...sorting.itemProps(id)} data-slot="site-link" className={`${ROW} ${ROW_TWO} ${sortStateClass}`}>
      <SortHandle sorting={sorting} id={id} name={name} />
      <button
        type="button"
        aria-label={tr.edit(name)}
        title={name}
        onClick={onEdit}
        className={`${ROW_LINK} text-left`}
      >
        <span className={`${ROW_ICON} ${hidden ? 'opacity-60' : ''}`}>
          <LinkIcon link={link} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className={`${ROW_TITLE} ${hidden ? 'text-muted-foreground' : ''}`}>{name}</span>
            {!on && (
              <Badge variant="secondary" className="shrink-0">
                {tr.off}
              </Badge>
            )}
          </span>
          <span className={`block ${ROW_SECOND}`}>{where}</span>
        </span>
        {!hidden && (
          <span className="hidden max-w-1/2 truncate text-xs/4 text-muted-foreground @xl:block" title={shownIn}>
            {shownIn}
          </span>
        )}
      </button>
      <RowActionsMenu
        label={tr.actions(name)}
        actions={[
          { label: tsl.menu.edit, icon: <Pencil />, onSelect: onEdit },
          { label: tsl.menu.up, icon: <ArrowUp />, disabled: busy || at <= 0, onSelect: () => sorting.move(id, -1) },
          {
            label: tsl.menu.down,
            icon: <ArrowDown />,
            disabled: busy || at >= sorting.count - 1,
            onSelect: () => sorting.move(id, 1),
          },
          {
            label: on ? tsl.menu.off : tsl.menu.on,
            icon: on ? <EyeOff /> : <Eye />,
            hidden: !own,
            disabled: busy,
            onSelect: onTurn,
          },
          { label: tsl.menu.remove, icon: <Trash2 />, hidden: !own, danger: true, separated: true, onSelect: onRemove },
        ]}
      />
    </li>
  )
}
