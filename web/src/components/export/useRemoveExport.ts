import { toast } from 'sonner'
import { exportActive, useDeleteMyExport } from '@/api/myExports'
import type { MyExport } from '@/api/types'
import { tmx } from '@/i18n/myExports'

// Deleting an export, or calling off one still being made, with what the person is told of it.
export function useRemoveExport(): { busy: boolean; remove: (e: MyExport) => void } {
  const del = useDeleteMyExport()
  const remove = (e: MyExport) => {
    const active = exportActive(e)
    del.mutate(e.id, {
      onSuccess: () => toast.success(active ? tmx.canceled : tmx.deleted, { duration: 1500 }),
      onError: (err) => toast.error(err instanceof Error && err.message ? err.message : tmx.deleteFailed),
    })
  }
  return { busy: del.isPending, remove }
}
