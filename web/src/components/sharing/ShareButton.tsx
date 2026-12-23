// The way to the Share dialog in a top bar: an icon and a word, the icon alone where the bar is narrow.

import { UserPlus } from 'lucide-react'
import { useSession } from '@/api/hooks'
import { topBarTextButton } from '@/components/layout/topBarStyles'
import { hideFrom, FOLD } from '@/components/layout/topBarFold'
import { Button } from '@/components/ui/button'
import { viewAsId } from '@/lib/viewAs'
import { tsh } from '@/i18n/sharing'

// Where there is something to share: a server with accounts, not a view as another person.
export function useCanShare(): boolean {
  return useSession().data?.mode === 'accounts' && viewAsId() === null
}

export function ShareButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      onClick={onClick}
      aria-label={tsh.share}
      title={tsh.share}
      data-slot="share-button"
      className={`${topBarTextButton} max-sm:w-9 max-sm:border-transparent max-sm:px-0`}
    >
      <UserPlus />
      <span className={`max-sm:hidden ${hideFrom[FOLD.words]}`}>{tsh.share}</span>
    </Button>
  )
}
