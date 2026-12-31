import { useContext } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { useLocation } from 'react-router'
import { useActiveSpace, useSeesHistory } from '@/api/hooks'
import { TopBar } from '@/components/layout/TopBar'
import type { Up } from '@/components/layout/BackButton'
import { BarPageTitle } from '@/components/layout/BarPageTitle'
import { topBarButton } from '@/components/layout/topBarStyles'
import { useCanShare } from '@/components/sharing/ShareButton'
import { LostAccess } from '@/components/sharing/lostAccess'
import { useIsMobile } from '@/hooks/use-mobile'
import { t } from '@/i18n'
import { loadMode } from '@/source/editMode'
import { PageActions } from './PageActions'
import type { KnownDocument } from './PageHead'
import { SavedIcon } from './SaveIndicator'

const NOWHERE = { current: null }
const named = (label: string) => `button[aria-label="${CSS.escape(label)}"]`

/** The bar of a document that has no editor yet. On a phone it has its buttons from the first frame, as far as what is
 *  known tells them. The star is the real one; a press on another is handed to `onPress`, as a selector of the button of
 *  the editor's it stands for (StillTap). */
export function StillBar({
  space,
  id,
  known,
  up,
  onPress = () => {},
  fixed = false,
}: {
  space: string
  id: string
  known?: KnownDocument
  up?: Up
  onPress?: (button: string) => void
  // The page is shown as it was kept, and has no editor for now: no button stands for one of the editor's.
  fixed?: boolean
}) {
  const phone = useIsMobile()
  const shared = useActiveSpace().spaces.some((s) => s.id === space)
  const lost = useContext(LostAccess)
  const history = useSeesHistory()
  const canShare = useCanShare() && shared && !lost
  const { state } = useLocation()
  // (With its history open from the start the bar has other buttons.)
  if (!phone || !known || (state as { openHistory?: boolean } | null)?.openHistory) return <TopBar up={up} />
  if (fixed)
    return (
      <TopBar up={up}>
        <BarPageTitle of={NOWHERE} text={known.title.trim() || t.editor.untitled} />
      </TopBar>
    )
  const press = (label: string) => () => onPress(named(label))
  // Side by side is the text alone in a window this narrow.
  const mode = loadMode() === 'source' ? 'source' : 'rich'
  return (
    <TopBar
      up={up}
      actions={
        <PageActions
          id={id}
          readOnly={known.readOnly}
          mode={mode}
          wide={false}
          modes={press(t.modes.label)}
          onMode={(m) => onPress(named(t.modes[m]))}
          onBacklinks={press(t.pageLinks.backlinksOpen)}
          onHistory={history ? press(t.history.open) : undefined}
          canSave={known.saved === 'drafted'}
          onSave={press(t.editor.saveVersion)}
          onShare={canShare ? () => onPress('[data-slot="share-button"]') : undefined}
          menu={
            <button
              type="button"
              aria-haspopup="dialog"
              aria-label={t.editor.more}
              title={t.editor.more}
              className={topBarButton}
              onClick={press(t.editor.more)}
            >
              <MoreHorizontal />
            </button>
          }
        />
      }
    >
      <BarPageTitle
        of={NOWHERE}
        away={mode === 'source'}
        text={known.title.trim() || t.editor.untitled}
        end={
          known.readOnly === false && known.saved ? (
            <SavedIcon state={known.saved} onPress={() => onPress('[data-slot="save-state"]')} />
          ) : null
        }
      />
    </TopBar>
  )
}
