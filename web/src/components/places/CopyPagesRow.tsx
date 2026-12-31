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

/** What the entry says, as an item of a menu, and a second line; null where there is nothing to copy. */
export function useCopyEntry(): { words: string; note?: string } | null {
  const offer = useCopyOffer(useCopier()).data
  const running = useCopyRun()?.running
  if (running) return { words: tcp.copying }
  if (!hasCopies(offer)) return null
  return {
    words: offer.spaces.length ? tcp.menu : tcp.menuTodos,
    note: offer.record.chosen ? tcp.wasInterrupted : undefined,
  }
}

export function CopyPagesRow() {
  const entry = useCopyEntry()
  return (
    <Reveal open={entry !== null}>
      {entry && (
        <MeRow Icon={CopyPlus} label={rowWords(entry.words)} note={entry.note} onClick={() => showCopy(true)} />
      )}
    </Reveal>
  )
}

// What is under way keeps its "…".
const rowWords = (words: string) => (words === tcp.copying ? words : onButton(words))

export function CopyPagesSection() {
  const entry = useCopyEntry()
  return (
    <Reveal open={entry !== null}>
      {entry && (
        <SettingsSection title={tcp.settingsTitle}>
          <p className="text-sm text-muted-foreground">{tcp.settingsHelp}</p>
          <Reveal open={!!entry.note}>
            <p className="text-sm text-warning">{tcp.unfinished}</p>
          </Reveal>
          <div>
            <Button variant="outline" onClick={() => showCopy(true)}>
              <CopyPlus aria-hidden="true" />
              {rowWords(entry.words)}
            </Button>
          </div>
        </SettingsSection>
      )}
    </Reveal>
  )
}
