// The ways to the copy of this device's pages and to-dos to the account (docs/design/apps.md §6.8, "A phone without an
// account"), in the account place of a phone whose own pages were used: a row on Me, an item of the account's menu in a
// window without Me (layout/UserMenu), and a part of Settings, Import. All open one window (CopyHost).

import { CopyPlus } from 'lucide-react'
import { MeRow } from '@/components/layout/MeRow'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { tcp } from '@/i18n/copyPages'
import { onButton } from '@/i18n/menuWords'
import { hasCopies, showCopy, useCopier, useCopyOffer, useCopyRun } from '@/lib/copyRun'

/** What the entry says, as an item of a menu; null where there is nothing to copy. */
export function useCopyEntry(): string | null {
  const offer = useCopyOffer(useCopier()).data
  const running = useCopyRun()?.running
  if (running) return tcp.copying
  if (!hasCopies(offer)) return null
  return offer.spaces.length ? tcp.menu : tcp.menuTodos
}

export function CopyPagesRow() {
  const words = useCopyEntry()
  return (
    <Reveal open={words !== null}>
      {words !== null && <MeRow Icon={CopyPlus} label={rowWords(words)} onClick={() => showCopy(true)} />}
    </Reveal>
  )
}

// What is under way keeps its "…".
const rowWords = (words: string) => (words === tcp.copying ? words : onButton(words))

export function CopyPagesSection() {
  const words = useCopyEntry()
  return (
    <Reveal open={words !== null}>
      {words !== null && (
        <SettingsSection title={tcp.settingsTitle}>
          <p className="text-sm text-muted-foreground">{tcp.settingsHelp}</p>
          <div>
            <Button variant="outline" onClick={() => showCopy(true)}>
              <CopyPlus aria-hidden="true" />
              {rowWords(words)}
            </Button>
          </div>
        </SettingsSection>
      )}
    </Reveal>
  )
}
