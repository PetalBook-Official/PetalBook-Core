import { FolderInput, ListChecks, MoreHorizontal, Tags, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FOLD, hideBefore, hideFrom, smallSquareFrom } from '@/components/layout/topBarFold'
import { useBarFold } from '@/components/layout/TopBar'
import { t } from '@/i18n'
import { onButton } from '@/i18n/menuWords'

// Shown while anything is selected: how many, and what can be done to all of
// them. It takes the place of the listing's own controls in the top bar (as
// mail and file apps do), so it is always in the same spot, never over the
// rows, and showing it moves nothing.
export function SelectionBar({
  count,
  pagesOnly = true,
  onSetField,
  onTags,
  onMove,
  onDelete,
  onClear,
}: {
  count: number
  // Whether only pages are selected: a field or the tags are changed in pages, not in folders.
  pagesOnly?: boolean
  onSetField?: () => void
  onTags?: () => void
  // Not given while the space is read only over a quota: deleting is left, moving is refused.
  onMove?: () => void
  onDelete: () => void
  onClear: () => void
}) {
  // The menu is drawn outside the bar, so it asks the bar which step it is on.
  const fold = useBarFold()
  const extra = Boolean(onSetField || onTags)
  return (
    <div role="toolbar" aria-label={t.manage.selectionBar} className="bar-group flex items-center gap-1">
      {/* The count stays in words on every width: on a phone the trail gives way to it (PageListView), not the other way. */}
      <span className="mr-1 text-sm pointer-coarse:ml-2 font-medium whitespace-nowrap tabular-nums" aria-live="polite">
        {t.manage.selected(count)}
      </span>
      {/* While the bar has room the two are buttons; as it folds (a phone) they are one menu, so the bar never
          runs over the title. */}
      {onSetField && (
        <Button
          variant="ghost"
          size="sm"
          className={`${smallSquareFrom[FOLD.words]} ${hideFrom[FOLD.extras]}`}
          onClick={onSetField}
          disabled={!pagesOnly}
          title={pagesOnly ? onButton(t.manage.setField) : t.manage.pagesOnly}
          aria-label={onButton(t.manage.setField)}
        >
          <ListChecks />
          <span className={hideFrom[FOLD.words]}>{onButton(t.manage.setField)}</span>
        </Button>
      )}
      {onTags && (
        <Button
          variant="ghost"
          size="sm"
          className={`${smallSquareFrom[FOLD.words]} ${hideFrom[FOLD.extras]}`}
          onClick={onTags}
          disabled={!pagesOnly}
          title={pagesOnly ? onButton(t.manage.editTags) : t.manage.pagesOnly}
          aria-label={onButton(t.manage.editTags)}
        >
          <Tags />
          <span className={hideFrom[FOLD.words]}>{onButton(t.manage.editTags)}</span>
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className={`${hideBefore[extra ? FOLD.extras : FOLD.secondary]}`}
              aria-label={t.editor.more}
              title={t.editor.more}
            />
          }
        >
          <MoreHorizontal />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-40">
          {/* On the narrowest bar the move and the delete are here too. */}
          {onMove && fold >= FOLD.secondary && (
            <DropdownMenuItem onClick={onMove}>
              <FolderInput />
              {t.manage.move}
            </DropdownMenuItem>
          )}
          {onSetField && (
            <DropdownMenuItem disabled={!pagesOnly} onClick={onSetField}>
              <ListChecks />
              {t.manage.setField}
            </DropdownMenuItem>
          )}
          {onTags && (
            <DropdownMenuItem disabled={!pagesOnly} onClick={onTags}>
              <Tags />
              {t.manage.editTags}
            </DropdownMenuItem>
          )}
          {fold >= FOLD.secondary && (
            <DropdownMenuItem variant="destructive" onClick={onDelete}>
              <Trash2 />
              {t.manage.delete}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {onMove && (
        <Button
          variant="ghost"
          size="sm"
          onClick={onMove}
          aria-label={onButton(t.manage.move)}
          className={`${smallSquareFrom[FOLD.words]} ${hideFrom[FOLD.secondary]}`}
        >
          <FolderInput />
          <span className={hideFrom[FOLD.words]}>{onButton(t.manage.move)}</span>
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        onClick={onDelete}
        aria-label={onButton(t.manage.delete)}
        className={`text-destructive hover:bg-destructive/10 hover:text-destructive ${smallSquareFrom[FOLD.words]} ${hideFrom[FOLD.secondary]}`}
      >
        <Trash2 />
        <span className={hideFrom[FOLD.words]}>{onButton(t.manage.delete)}</span>
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={onClear}
        aria-label={t.manage.clearSelection}
        title={t.manage.clearSelection}
      >
        <X />
      </Button>
    </div>
  )
}
