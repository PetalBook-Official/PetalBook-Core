import type { ReactNode } from 'react'
import { Code, Columns2, History, Link2, Lock, Save, Type } from 'lucide-react'
import { StarButton } from '@/components/favorites/StarButton'
import { BarChoice } from '@/components/layout/BarChoice'
import { BarGroup } from '@/components/layout/BarStrip'
import { FOLD, hideBefore, hideFrom, squareFrom } from '@/components/layout/topBarFold'
import { topBarButton, topBarStatus, topBarTextButton } from '@/components/layout/topBarStyles'
import { ShareButton } from '@/components/sharing/ShareButton'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useStays } from '@/components/ui/motion'
import { shortcutText } from '@/components/editor/shortcuts'
import { t } from '@/i18n'
import type { EditMode } from '@/source/editMode'

// What the top bar of a document has at its end. The editor draws it, and so does the page that has none yet (StillBar):
// the same component, so that the one takes over from the other with nothing to be seen.

export function PageActions({
  id,
  readOnly,
  why,
  versions = true,
  over = false,
  bell,
  mode,
  modes,
  wide,
  onMode,
  backlinksOpen = false,
  onBacklinks,
  onHistory,
  onNearHistory,
  canSave,
  onSave,
  onShare,
  menu,
}: {
  id: string
  // (undefined: not known yet. Nothing is said of it then.)
  readOnly: boolean | undefined
  // Why it is read only, where that is not the space's doing.
  why?: string
  // Saving a version is not refused.
  versions?: boolean
  // Something is open over the page (its history): the star alone stays.
  over?: boolean
  bell?: ReactNode
  mode: EditMode
  // The button that has the modes where the bar is narrow, if it is not to open them itself.
  modes?: () => void
  wide: boolean
  // Absent in a peek, which is rich text alone.
  onMode?: (mode: EditMode) => void
  backlinksOpen?: boolean
  // Absent in a peek.
  onBacklinks?: () => void
  // Absent where the caller does not see the history.
  onHistory?: () => void
  // A pointer or the focus reaches the button of the history.
  onNearHistory?: () => void
  canSave: boolean
  onSave: () => void
  // Absent where there is nothing to share with.
  onShare?: () => void
  menu: ReactNode
}) {
  const said = useStays(`bar-status|${id}`)
  const group = useStays(`bar|${id}`)
  const links = backlinksOpen ? t.pageLinks.backlinksClose : t.pageLinks.backlinksOpen
  return (
    <>
      {/* A status, not a button: plain text on the same line, and only the icon where the bar is narrow. */}
      {readOnly && (
        <div
          {...said}
          data-slot="bar-status"
          onPointerEnter={(e) => (e.currentTarget.title = e.currentTarget.textContent ?? '')}
          className={`${topBarStatus} min-w-0 fold-1:gap-0 fold-1:[&>*]:gap-0 fold-1:[&>*]:text-[0px]`}
        >
          <span className="inline-flex items-center gap-1 text-xs" title={why ?? t.permissions.readOnlyNote}>
            <Lock className="size-3.5" />
            {t.permissions.readOnly}
          </span>
        </div>
      )}
      <BarGroup {...group}>
        <StarButton
          target={{ kind: 'page', target: id }}
          labels={{ add: t.fav.addPage, remove: t.fav.removePage }}
          className={topBarButton}
        />
        {!over && (
          <>
            {bell}
            {onMode && <ModeSwitch mode={mode} wide={wide} onChange={onMode} onOpen={modes} />}
            {onBacklinks && (
              <Button
                variant="ghost"
                aria-pressed={backlinksOpen}
                onClick={onBacklinks}
                title={links}
                aria-label={links}
                className={`${topBarButton} ${hideFrom[FOLD.extras]}`}
              >
                <Link2 />
              </Button>
            )}
            {onHistory && (
              <Button
                variant="ghost"
                onClick={onHistory}
                onPointerEnter={onNearHistory}
                onFocus={onNearHistory}
                title={t.history.openHint}
                aria-label={t.history.open}
                className={`${topBarTextButton} ${squareFrom[FOLD.words]} ${hideFrom[FOLD.extras]}`}
              >
                <History />
                <span className={hideFrom[FOLD.words]}>{t.history.open}</span>
              </Button>
            )}
            {readOnly === false && versions && (
              <Button
                variant="ghost"
                disabled={!canSave}
                onClick={onSave}
                title={t.editor.saveVersionHint(shortcutText('Mod-s'))}
                aria-label={t.editor.saveVersion}
                className={`${topBarTextButton} ${squareFrom[FOLD.words]} ${hideFrom[FOLD.secondary]}`}
              >
                <Save />
                <span className={hideFrom[FOLD.words]}>{t.editor.saveVersion}</span>
              </Button>
            )}
            {onShare && <ShareButton onClick={onShare} />}
            {menu}
          </>
        )}
      </BarGroup>
    </>
  )
}

function ModeSwitch({
  mode,
  wide,
  onChange,
  onOpen,
}: {
  mode: EditMode
  wide: boolean
  onChange: (m: EditMode) => void
  onOpen?: () => void
}) {
  const modes = [
    ['rich', t.modes.rich, Type],
    ['source', t.modes.source, Code],
    ...(wide ? [['split', t.modes.split, Columns2] as const] : []),
  ] as const
  const Current = modes.find(([m]) => m === mode)?.[2] ?? Type
  const button = {
    'aria-label': t.modes.label,
    title: t.modes.label,
    className: `${topBarButton} ${hideBefore[FOLD.switches]}`,
    children: <Current className="size-4" />,
  }
  return (
    <>
      {/* Like the list's view switch: one button per mode where the top bar is wide enough, one button that opens the
          same choices where it is narrow. */}
      <BarChoice
        label={t.modes.label}
        value={mode}
        options={modes.map(([value, label, icon]) => ({ value, label, icon }))}
        onChange={onChange}
        className={hideFrom[FOLD.switches]}
      />
      {onOpen ? (
        <button type="button" aria-haspopup="menu" onClick={onOpen} {...button} />
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger {...button} />
          <DropdownMenuContent align="end" className="min-w-40">
            <DropdownMenuRadioGroup value={mode} onValueChange={(v) => onChange(v as EditMode)}>
              {modes.map(([m, label, Icon]) => (
                <DropdownMenuRadioItem key={m} value={m}>
                  <Icon />
                  {label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  )
}
