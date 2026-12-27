// The rows of "Me" that are about the places of a phone's app (docs/design/apps.md §6.8).

import { CircleUserRound, HardDrive, LogIn } from 'lucide-react'
import { MeRow } from '@/components/layout/MeRow'
import { Reveal } from '@/components/ui/motion'
import { ROW_LIST, ROW_LIST_OUT } from '@/lib/listRow'
import { t } from '@/i18n'
import { accountLabel, goToPlace, useOtherPlace } from './usePlaces'

// In this device's pages, where a person is on an account's: what this place is, and the way to the account.
export function DeviceGroup() {
  const account = useOtherPlace()
  return (
    <div className={`${ROW_LIST} ${ROW_LIST_OUT}`} data-slot="me-device">
      <MeRow Icon={HardDrive} label={t.places.thisDevice} note={t.places.onlyHere} strong />
      <Reveal open={!!account}>
        {account && (
          <MeRow
            Icon={account.used ? CircleUserRound : LogIn}
            label={accountLabel(account)}
            onClick={() => void goToPlace(account)}
          />
        )}
      </Reveal>
    </div>
  )
}

// In the account's pages: the way back to this device's, once they have been used.
export function DevicePagesRow() {
  const pages = useOtherPlace()
  return (
    <Reveal open={!!pages}>
      {pages && <MeRow Icon={HardDrive} label={t.places.pagesOnDevice} onClick={() => void goToPlace(pages)} />}
    </Reveal>
  )
}
