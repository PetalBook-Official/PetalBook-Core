import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useBatchPages } from '@/api/hooks'
import type { PageType, RefusedPage } from '@/api/types'
import { Spinner } from '@/components/common'
import { FieldControl } from '@/components/props/PropControls'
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
import { NativeSelect } from '@/components/ui/native-select'
import { fieldChoices, refusedPagesOf } from '@/lib/bulk'
import { errorMessage } from '@/api/hooks'
import { t } from '@/i18n'
import { tbk } from '@/i18n/bulk'
import { RefusedPages } from './RefusedPages'

const OTHER = '\u0000other'

export type PageRef = { id: string; label: string }

// Gives one field the same value in every selected page, as one change. The choices are the properties of the
// folder's type and the page's own header fields, with the same inputs as the page's properties panel. A refusal
// (422) names the pages and nothing was changed; the dialog stays open for another try. Loaded when first opened.
export default function SetFieldDialog({
  pages,
  type,
  onDone,
  onClose,
}: {
  pages: PageRef[]
  type: PageType | undefined
  onDone: () => void
  onClose: () => void
}) {
  const batch = useBatchPages()
  const choices = useMemo(() => fieldChoices(type), [type])
  const [pick, setPick] = useState<string>(choices[0]?.key ?? OTHER)
  const [otherKey, setOtherKey] = useState('')
  const [value, setValue] = useState<unknown>(undefined)
  const [clear, setClear] = useState(false)
  const [refused, setRefused] = useState<RefusedPage[] | null>(null)

  const choice = choices.find((c) => c.key === pick)
  const key = pick === OTHER ? otherKey.trim() : pick
  const kind = choice?.kind ?? 'text'
  const ready = key !== '' && (clear || (value !== undefined && value !== ''))
  const nameOf = (id: string) => pages.find((p) => p.id === id)?.label || tbk.unknownPage
  const typeName = type && !type.error ? type.title || type.name : ''
  const props = choices.filter((c) => !c.header)
  const headers = choices.filter((c) => c.header)

  const choose = (to: string) => {
    setPick(to)
    setValue(undefined)
    setRefused(null)
  }

  const submit = async () => {
    if (!ready || batch.isPending) return
    setRefused(null)
    try {
      const ans = await batch.mutateAsync({ op: 'set', ids: pages.map((p) => p.id), key, value: clear ? null : value })
      const changed = ans.changed ?? 0
      if (changed === 0) toast(tbk.unchanged(ans.pages))
      else toast.success(tbk.changed(changed, ans.pages))
      onDone()
      onClose()
    } catch (e) {
      const named = refusedPagesOf(e)
      if (named.length > 0) setRefused(named)
      else toast.error(t.fmt.labelled(tbk.failed, errorMessage(e, '')))
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <DialogHeader>
            <DialogTitle>{tbk.setTitle(pages.length)}</DialogTitle>
            <DialogDescription>{tbk.setHelp}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="bulk-field">{tbk.field}</Label>
            <NativeSelect
              id="bulk-field"
              value={pick}
              onChange={(e) => choose(e.target.value)}
              className="pointer-coarse:h-11"
            >
              {props.length > 0 && (
                <optgroup label={tbk.propsGroup(typeName)}>
                  {props.map((c) => (
                    <option key={c.key} value={c.key}>
                      {type?.fields.find((f) => f.key === c.key)?.title || c.key}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label={tbk.headerGroup}>
                {headers.map((c) => (
                  <option key={c.key} value={c.key}>
                    {tbk.headers[c.key as keyof typeof tbk.headers]}
                  </option>
                ))}
              </optgroup>
              <option value={OTHER}>{tbk.otherKey}</option>
            </NativeSelect>
          </div>
          {pick === OTHER && (
            <div className="grid gap-1.5">
              <Label htmlFor="bulk-key">{tbk.keyLabel}</Label>
              <Input
                id="bulk-key"
                autoComplete="off"
                value={otherKey}
                placeholder={tbk.keyPlaceholder}
                onChange={(e) => setOtherKey(e.target.value)}
                className="pointer-coarse:h-11"
              />
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="bulk-value">{tbk.value}</Label>
            <div className={clear ? 'pointer-events-none opacity-50' : undefined} aria-disabled={clear || undefined}>
              <FieldControl
                // A new control for each field: what was typed for another one is not carried over.
                key={pick}
                field={{ kind, options: choice?.options }}
                value={value}
                onChange={(v) => {
                  setValue(v)
                  setRefused(null)
                }}
                readOnly={clear}
                id="bulk-value"
                label={tbk.value}
              />
            </div>
          </div>
          <label className="flex min-h-6 cursor-pointer items-center gap-2 text-sm pointer-coarse:min-h-11">
            <input
              type="checkbox"
              checked={clear}
              onChange={(e) => {
                setClear(e.target.checked)
                setRefused(null)
              }}
              className="size-4 pointer-coarse:size-5"
            />
            {tbk.removeField}
          </label>
          {refused && <RefusedPages pages={refused} nameOf={nameOf} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} className="pointer-coarse:h-11">
              {tbk.cancel}
            </Button>
            <Button type="submit" disabled={!ready || batch.isPending} className="pointer-coarse:h-11">
              {batch.isPending ? <Spinner /> : null}
              {batch.isPending ? tbk.applying : tbk.apply}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
