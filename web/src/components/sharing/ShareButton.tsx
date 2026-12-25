// The way to the Share dialog in a top bar: an icon and a word, the icon alone where the bar is narrow, and on its last
// step the "…" menu alone, which has it. Home has no such menu: its bar is never that full (TopBar's least widths).

import { UserPlus } from 'lucide-react'
import { useSession } from '@/api/hooks'
import { topBarTextButton } from '@/components/layout/topBarStyles'
import { FOLD, hideFrom, squareFrom } from '@/components/layout/topBarFold'
import { Button } from '@/components/ui/button'
import { viewAsId } from '@/lib/viewAs'
import { tsh } from '@/i18n/sharing'
import { onButton } from '@/i18n/menuWords'

// Where there is something to share: a server with accounts, not a view as another person.
export function useCanShare(): boolean {
  return useSession().data?.mode === 'accounts' && viewAsId() === null
}

export function ShareButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      onClick={onClick}
      aria-label={onButton(tsh.share)}
      title={onButton(tsh.share)}
      data-slot="share-button"
      className={`${topBarTextButton} ${squareFrom[FOLD.words]} ${hideFrom[FOLD.secondary]}`}
    >
      <UserPlus />
      <span className={hideFrom[FOLD.words]}>{onButton(tsh.share)}</span>
    </Button>
  )
}
