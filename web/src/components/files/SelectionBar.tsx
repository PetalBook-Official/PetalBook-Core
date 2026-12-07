import { FolderInput, ListChecks, MoreHorizontal, Tags, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { FOLD, hideBefore, hideFrom } from '@/components/layout/topBarFold'
import { t } from '@/i18n'

// A finger needs 44 pixels.
const TOUCH = 'pointer-coarse:min-h-11 pointer-coarse:min-w-11'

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
  onMove: () => void
  onDelete: () => void
  onClear: () => void
}) {
  return (
    <div role="toolbar" aria-label={t.manage.selectionBar} className="flex items-center gap-1">
      <span className="mr-1 text-sm font-medium whitespace-nowrap tabular-nums" aria-live="polite">
        <span className={hideFrom[FOLD.switches]}>{t.manage.selected(count)}</span>
        <span
          className={hideBefore[FOLD.switches]}
          title={t.manage.selected(count)}
          aria-label={t.manage.selected(count)}
        >
          {count}
        </span>
      </span>
      {/* While the bar has room the two are buttons; as it folds (a phone) they are one menu, so the bar never
          runs over the title. */}
      {(onSetField || onTags) && (
        <>
          {onSetField && (
            <Button
              variant="ghost"
              size="sm"
              className={`${TOUCH} ${hideFrom[FOLD.extras]}`}
              onClick={onSetField}
              disabled={!pagesOnly}
              title={pagesOnly ? t.manage.setField : t.manage.pagesOnly}
              aria-label={t.manage.setField}
            >
              <ListChecks />
              <span className={hideFrom[FOLD.words]}>{t.manage.setField}</span>
            </Button>
          )}
          {onTags && (
            <Button
              variant="ghost"
              size="sm"
              className={`${TOUCH} ${hideFrom[FOLD.extras]}`}
              onClick={onTags}
              disabled={!pagesOnly}
              title={pagesOnly ? t.manage.editTags : t.manage.pagesOnly}
              aria-label={t.manage.editTags}
            >
              <Tags />
              <span className={hideFrom[FOLD.words]}>{t.manage.editTags}</span>
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className={`${TOUCH} ${hideBefore[FOLD.extras]}`}
                  aria-label={t.editor.more}
                  title={t.editor.more}
                />
              }
            >
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-40">
              {/* On the narrowest bar the move is here too. */}
              <DropdownMenuItem onClick={onMove} className={`pointer-coarse:min-h-11 ${hideBefore[FOLD.secondary]}`}>
                <FolderInput />
                {t.manage.move}
              </DropdownMenuItem>
              {onSetField && (
                <DropdownMenuItem disabled={!pagesOnly} onClick={onSetField} className="pointer-coarse:min-h-11">
                  <ListChecks />
                  {t.manage.setField}
                </DropdownMenuItem>
              )}
              {onTags && (
                <DropdownMenuItem disabled={!pagesOnly} onClick={onTags} className="pointer-coarse:min-h-11">
                  <Tags />
                  {t.manage.editTags}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </>
      )}
      <Button variant="ghost" size="sm" onClick={onMove} className={`${TOUCH} ${hideFrom[FOLD.secondary]}`}>
        <FolderInput />
        <span className={hideFrom[FOLD.words]}>{t.manage.move}</span>
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={onDelete}
        className={`${TOUCH} text-destructive hover:bg-destructive/10 hover:text-destructive`}
      >
        <Trash2 />
        <span className={hideFrom[FOLD.words]}>{t.manage.delete}</span>
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        className={TOUCH}
        onClick={onClear}
        aria-label={t.manage.clearSelection}
        title={t.manage.clearSelection}
      >
        <X />
      </Button>
    </div>
  )
}
