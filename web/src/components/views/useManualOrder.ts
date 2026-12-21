import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { keys, useSaveViews, useSpaceId } from '@/api/hooks'
import type { SavedView, ViewList, ViewScope } from '@/api/types'
import { isManual, mergeOrder, orderable, orderOf } from '@/lib/manualOrder'
import type { ViewState } from '@/lib/savedViews'
import type { Written } from '@/lib/workingCopy'
import { t } from '@/i18n'

// Putting the pages of a folder's or a tag's view in order by hand (docs/api.md, "Manual order (5.8)"): the new order is
// written into the view (a PUT of the views with their rev, as any change of a view), and what shows the pages is read
// again. A write that finds the views changed meanwhile (409) reads them again and is made once more on what is there;
// if that fails too, the person is told and the pages stay as they were.

interface Args {
  scope: ViewScope | null
  // The view shown, and what is shown of it now (its working copy: whether it is sorted by hand).
  active: SavedView | null
  state: ViewState
  list: ViewList | null
  // Whether the person may save views, and whether a write of the views is on its way.
  write: boolean
  busy: boolean
  begin: () => void
  end: (w: Written | null) => void
  // How many pages the folder or tag has (null: not known yet): over the most an order holds, it cannot be made by hand.
  count: number | null
}

export interface ManualOrder {
  // The view is sorted by hand (what the listing asks for: `sort=manual&view=…`).
  on: boolean
  // Pages can be dragged (the handles are there).
  enabled: boolean
  // A write of the views is on its way: a move waits for it.
  locked: boolean
  // The view is sorted by hand but has too many pages to be ordered by hand: dragging is off and the page says why.
  tooMany: boolean
  order: string[]
  // `seq` is the order of what is on screen (the whole of a listing so far, or one column of a board).
  commit: (seq: string[]) => Promise<boolean>
}

export function useManualOrder({ scope, active, state, list, write, busy, begin, end, count }: Args): ManualOrder {
  const save = useSaveViews(scope ?? { folder: '' })
  const qc = useQueryClient()
  const space = useSpaceId()
  const on = scope !== null && active !== null && isManual(state.sort)
  const fits = orderable(count)
  const enabled = on && write && list !== null && fits
  const order = orderOf(active)

  const commit = async (seq: string[]): Promise<boolean> => {
    if (!enabled || busy || !active || !list || !scope) return false
    const merged = mergeOrder(order, seq)
    if (!merged) {
      toast.error(t.list.manual.tooMany(1000))
      return false
    }
    begin()
    let written: Written | null = null
    try {
      let views = list.views
      let rev = list.rev
      let mine = true
      for (let attempt = 0; ; attempt++) {
        const next = mine ? merged : mergeOrder(orderOf(views.find((v) => v.id === active.id)), seq)
        if (!next) {
          toast.error(t.list.manual.tooMany(1000))
          return false
        }
        // Only the order changes, in the view as it was last read: what the person changed on screen and has not saved
        // stays unsaved.
        const sent = views.map((v) => (v.id === active.id ? { ...v, order: next } : v))
        try {
          const done = await save.mutateAsync({ baseRev: rev, views: sent })
          written = { op: 'save', on: active.id, sent, got: done.list.views }
          // What shows the pages reads them again, and is waited for: the caller keeps the move on screen until then.
          await Promise.all([
            qc.invalidateQueries({ queryKey: [...keys.pages(space), 'list'] }),
            qc.invalidateQueries({ queryKey: [...keys.pages(space), 'board'] }),
            qc.invalidateQueries({ queryKey: keys.sidebar(space) }),
          ])
          return true
        } catch (e) {
          if (attempt > 0 || !(e instanceof ApiError) || e.code !== 'conflict') throw e
          // The views were read again by the write; they are what the next try is made on.
          const fresh =
            qc.getQueryData<ViewList>(keys.views(space, scope)) ??
            (e.body as { current?: ViewList } | undefined)?.current
          if (!fresh || !fresh.views.some((v) => v.id === active.id)) {
            toast.error(t.list.manual.gone)
            return false
          }
          views = fresh.views
          rev = fresh.rev
          mine = false
        }
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === 'conflict') toast.error(t.list.manual.conflict)
      else toast.error(t.list.manual.saveFailed(e instanceof Error ? e.message : ''))
      return false
    } finally {
      end(written)
    }
  }
  return { on, enabled, locked: busy, tooMany: on && write && !fits, order, commit }
}
