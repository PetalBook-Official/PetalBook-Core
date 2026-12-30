import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useOrderPins } from '@/api/hooks'
import type { FolderPins, PageSummary } from '@/api/types'
import { useSortable } from '@/components/ui/sortable'
import { shift } from '@/lib/manualOrder'
import { t } from '@/i18n'

// Puts the pages of a folder's pinned section in order: the new order is sent, based on the rev of the pins that were
// shown. When somebody changed the pins in the meantime (409 `conflict`, which says how they are now) the same move is
// made once more on the pins as they are; if it no longer makes sense there (the page is gone, or the one whose place
// it took) the person is told.
export function usePinList(folder: string, pinned: readonly PageSummary[], rev: string, enabled: boolean) {
  const order = useOrderPins()
  const ids = pinned.map((p) => p.id)
  const names = new Map(pinned.map((p) => [p.id, p.label || t.list.blankPage]))

  const reorder = async (pins: string[], id: string) => {
    const target = ids[pins.indexOf(id)]!
    try {
      await order.mutateAsync({ folder, baseRev: rev, pins })
    } catch (e) {
      const now =
        e instanceof ApiError && e.code === 'conflict' ? (e.body as { current?: FolderPins })?.current : undefined
      const [from, to] = [now?.pins.indexOf(id) ?? -1, now?.pins.indexOf(target) ?? -1]
      if (!now || from < 0 || to < 0 || from === to) return void toast.error(t.pins.reorderFailed)
      await order
        .mutateAsync({ folder, baseRev: now.rev, pins: shift(now.pins, id, to - from) })
        .catch(() => toast.error(t.pins.reorderFailed))
    }
  }
  return useSortable({
    ids,
    enabled,
    nameOf: (id) => names.get(id) ?? '',
    onChange: (seq, id) => (order.isPending ? false : reorder(seq, id)),
  })
}
