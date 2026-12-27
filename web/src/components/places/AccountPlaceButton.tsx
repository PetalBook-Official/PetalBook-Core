// Beside the pages in a window wider than a phone, which has no "Me": the way from this device's pages to the account,
// at the foot of the sidebar, where the account's own menu stands.

import { CircleUserRound, LogIn } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { onButton } from '@/i18n/menuWords'
import { accountLabel, goToPlace, useOtherPlace } from './usePlaces'

export function AccountPlaceButton() {
  const account = useOtherPlace()
  if (!account) return null
  return (
    <Button variant="ghost" size="sm" className="pb-fade min-w-0 shrink" onClick={() => void goToPlace(account)}>
      {account.used ? <CircleUserRound aria-hidden="true" /> : <LogIn aria-hidden="true" />}
      <span className="truncate">{onButton(accountLabel(account))}</span>
    </Button>
  )
}
