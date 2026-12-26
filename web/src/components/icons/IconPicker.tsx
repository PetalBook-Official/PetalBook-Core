import { useState } from 'react'
import type { IconColor } from '@/api/types'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { chunk } from '@/lib/chunk'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useToldByToast } from '@/components/layout/useSpaceState'
import { isIconColor } from '@/lib/icons/colors'
import { noteRecent } from '@/lib/icons/recent'
import { firstGrapheme, isIconName } from '@/lib/icons/useIcons'
import { t } from '@/i18n'
import { PageIcon } from './PageIcon'

// The set of icons and the words to search it by are a chunk of their own: nothing of it is fetched until a picker is
// opened, and it is never fetched from anywhere but this server.
const IconPickerBody = chunk(() => import('./IconPickerBody'))

// "Icon and color" of a folder or a page: pick a Lucide icon (search by name, tag or Chinese) or type an emoji, and one
// of eight colors. `onSave` gets "" for no icon and "" for the default color.
export function IconPicker({
  open,
  onOpenChange,
  description,
  icon,
  color,
  fallback,
  onSave,
  title = t.icons.title,
  colors = true,
  colorsOnlyForNames = false,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  // The dialog's title, "Icon and color" unless the thing has no color.
  title?: string
  // Whether a color is chosen too, and whether only for a Lucide icon (a space's icon: an emoji or an image has none).
  colors?: boolean
  colorsOnlyForNames?: boolean
  description: string
  icon: string
  color: string
  // What is drawn when there is no icon (the default of the folder, the page or its type).
  fallback?: React.ReactNode
  onSave: (icon: string, color: IconColor | '') => Promise<unknown>
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent full className="flex flex-col [--layer-cap:40rem] sm:max-w-lg">
        {open && (
          <PickerForm
            title={title}
            colors={colors}
            colorsOnlyForNames={colorsOnlyForNames}
            description={description}
            icon={icon}
            color={isIconColor(color) ? color : ''}
            fallback={fallback}
            onSave={onSave}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function PickerForm({
  title,
  colors,
  colorsOnlyForNames,
  description,
  icon: first,
  color: firstColor,
  fallback,
  onSave,
  onClose,
}: {
  title: string
  colors: boolean
  colorsOnlyForNames: boolean
  description: string
  icon: string
  color: IconColor | ''
  fallback?: React.ReactNode
  onSave: (icon: string, color: IconColor | '') => Promise<unknown>
  onClose: () => void
}) {
  const [draft, setDraft] = useState<{ icon: string; color: IconColor | '' }>({ icon: first, color: firstColor })
  const [busy, setBusy] = useState(false)
  // The button that asked for the save; a choice in the grid is neither.
  const [asked, setAsked] = useState<'remove' | 'save' | null>(null)
  const [error, setError] = useState('')
  const { told } = useToldByToast()
  const save = async (next: { icon: string; color: IconColor | '' }, by: typeof asked = null) => {
    setAsked(by)
    setBusy(true)
    setError('')
    try {
      await onSave(next.icon, next.color)
      if (next.icon) noteRecent(next.icon)
      onClose()
    } catch (e) {
      if (told(e, title)) return
      setError(e instanceof Error && e.message ? e.message : t.icons.failed)
      setBusy(false)
    }
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <PageIcon icon={draft.icon} color={draft.color} fallback={fallback} className="size-5" />
          {title}
        </DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <IconPickerBody
        waiting={<PickerLoading />}
        icon={draft.icon}
        color={draft.color}
        colors={colors}
        colorsOnlyForNames={colorsOnlyForNames}
        onChange={setDraft}
      />
      <label className="flex shrink-0 items-center gap-2 text-sm">
        <span className="shrink-0 text-muted-foreground">{t.icons.emoji}</span>
        <input
          value={isIconName(draft.icon) ? '' : draft.icon}
          // One emoji, cut where a person sees one character end: an emoji with its skin tone, a flag, a family.
          onChange={(e) => setDraft({ ...draft, icon: firstGrapheme(e.target.value.trim()) })}
          placeholder={t.icons.emojiPlaceholder}
          aria-label={t.icons.emoji}
          className="h-11 min-w-0 flex-1 rounded-lg border bg-transparent px-3.5 outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
        />
      </label>
      <Reveal open={!!error}>
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      </Reveal>
      <DialogFooter className="sm:justify-between">
        <Button
          type="button"
          variant="ghost"
          busy={busy && asked === 'remove' && t.icons.remove}
          disabled={busy || (first === '' && firstColor === '')}
          onClick={() => void save({ icon: '', color: '' }, 'remove')}
        >
          {t.icons.remove}
        </Button>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {t.icons.cancel}
          </Button>
          <Button
            type="button"
            busy={busy && asked === 'save' && t.icons.save}
            disabled={busy}
            onClick={() => void save(draft, 'save')}
          >
            {t.icons.save}
          </Button>
        </div>
      </DialogFooter>
    </>
  )
}

// While the icons load: the shape of what is coming (a search box and rows of icons), quietly pulsing, so the dialog
// does not jump when they arrive. The words are there for a screen reader.
function PickerLoading() {
  return (
    <div
      className="flex min-h-56 flex-1 flex-col gap-3 overflow-hidden"
      data-slot="icon-picker-loading"
      aria-busy="true"
    >
      <span className="sr-only" role="status">
        {t.icons.loading}
      </span>
      <Skeleton className="h-11 shrink-0 rounded-lg" aria-hidden="true" />
      <Skeleton className="h-3 w-16 rounded" aria-hidden="true" />
      <div className="flex flex-wrap gap-0.5" aria-hidden="true">
        {Array.from({ length: 36 }, (_, i) => (
          <Skeleton key={i} className="size-8 bg-muted/70 pointer-coarse:size-9" />
        ))}
      </div>
    </div>
  )
}
