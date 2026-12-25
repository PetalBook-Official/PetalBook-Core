import { useState } from 'react'
import { toast } from 'sonner'
import { errorMessage, useBatchPages, useTags } from '@/api/hooks'
import type { RefusedPage } from '@/api/types'
import { Spinner } from '@/components/common'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useToldByToast } from '@/components/layout/useSpaceState'
import { MAX_BULK_TAGS, parseTags, refusedPagesOf, tagsProblem } from '@/lib/bulk'
import { t } from '@/i18n'
import { tbk } from '@/i18n/bulk'
import { RefusedPages } from './RefusedPages'
import type { PageRef } from './SetFieldDialog'
import { Reveal } from '@/components/ui/motion'

// Adds tags to, and takes tags from, every selected page, as one change. Loaded when first opened.
export default function TagsDialog({
  pages,
  onDone,
  onClose,
}: {
  pages: PageRef[]
  onDone: () => void
  onClose: () => void
}) {
  const batch = useBatchPages()
  const { told } = useToldByToast()
  const known = useTags()
  const [add, setAdd] = useState('')
  const [remove, setRemove] = useState('')
  const [refused, setRefused] = useState<RefusedPage[] | null>(null)
  const adds = parseTags(add)
  const drops = parseTags(remove)
  const problem = tagsProblem(adds, drops)
  const said = problem
    ? problem.kind === 'none'
      ? tbk.tagsNone
      : problem.kind === 'many'
        ? tbk.tagsMany(MAX_BULK_TAGS)
        : tbk.tagsBoth(problem.tag)
    : ''
  const nameOf = (id: string) => pages.find((p) => p.id === id)?.label || tbk.unknownPage

  const submit = async () => {
    if (problem || batch.isPending) return
    setRefused(null)
    try {
      const ans = await batch.mutateAsync({
        op: 'tags',
        ids: pages.map((p) => p.id),
        ...(adds.length ? { add: adds } : {}),
        ...(drops.length ? { remove: drops } : {}),
      })
      const changed = ans.changed ?? 0
      if (changed === 0) toast(tbk.unchanged(ans.pages))
      else toast.success(tbk.changed(changed, ans.pages))
      onDone()
      onClose()
    } catch (e) {
      if (told(e, tbk.failed)) return
      const named = refusedPagesOf(e)
      if (named.length > 0) setRefused(named)
      else toast.error(t.fmt.labeled(tbk.failed, errorMessage(e, '')))
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent sheet>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <DialogHeader>
            <DialogTitle>{tbk.tagsTitle(pages.length)}</DialogTitle>
            <DialogDescription>{tbk.tagsHelp}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="bulk-add">{tbk.addTags}</Label>
            <Input
              id="bulk-add"
              autoComplete="off"
              list="bulk-tags"
              value={add}
              onChange={(e) => setAdd(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="bulk-remove">{tbk.removeTags}</Label>
            <Input
              id="bulk-remove"
              autoComplete="off"
              list="bulk-tags"
              value={remove}
              onChange={(e) => setRemove(e.target.value)}
            />
          </div>
          <datalist id="bulk-tags">
            {(known.data?.tags ?? []).slice(0, 100).map((x) => (
              <option key={x.tag} value={x.tag} />
            ))}
          </datalist>
          {problem && problem.kind !== 'none' && (
            <p role="note" className="text-sm text-destructive">
              {said}
            </p>
          )}
          <Reveal open={!!refused}>{refused && <RefusedPages pages={refused} nameOf={nameOf} />}</Reveal>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {tbk.cancel}
            </Button>
            <Button type="submit" disabled={!!problem || batch.isPending}>
              {batch.isPending ? <Spinner /> : null}
              {batch.isPending ? tbk.applying : tbk.apply}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
