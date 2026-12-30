import type { ReactNode } from 'react'
import type { SpaceInfo } from '@/api/types'
import { useOpenSettings } from '@/components/settings/useSettings'
import { useQuestion } from '@/components/ui/question'
import { useCopies } from '@/hooks/use-copies'
import { tk } from '@/i18n/kept'
import { agree, deviceCopies, readCopies, seenOf } from '@/lib/deviceCopies'
import { useFeature } from '@/lib/features'
import { isOn } from '@/lib/known'
import { sayNotKept } from '@/lib/keepAsked'
import { setCopy } from '@/lib/shell'
import type { SpaceAction } from './useSpaceActions'

// "Keep on this device", in the menu of a space: in an app with an engine that keeps spaces, where the organization allows
// copies. One that is kept can be let go also where it does not any more.
export function useKeepHere(
  space: SpaceInfo | undefined,
  // Before anything is asked: a menu that is still open closes.
  beforeAsk?: () => void,
): { action: SpaceAction | null; question: ReactNode } {
  const { on, copies } = useCopies()
  const allowed = useFeature('features.offline')
  const { ask, question } = useQuestion()
  const openSettings = useOpenSettings()
  const copy = copies.find((c) => c.space === space?.id)
  const kept = !!copy && copy.state !== 'removing'
  // (A space that is open to the organization, or looked at in a view, is not the person's to keep.)
  const own = !!space?.role && !space.disabled && space.permissions.includes('read')
  if (!on || !space || !(kept || (isOn(allowed) && own))) return { action: null, question }
  const run = async () => {
    let done = await setCopy(space.id, !kept)
    // The app looks itself, each time, whether what is there is what the person was told of.
    let before: string | null | undefined
    for (let again = false; done === 'unsent'; again = true) {
      const words = tk.remove
      if (!again) beforeAsk?.()
      await readCopies()
      const seen = seenOf(space.id)
      const list = seen === null ? undefined : deviceCopies.get().changes.get(space.id)
      const text =
        seen === null
          ? words.unknown
          : list?.gone
            ? list.gone === 'gone'
              ? words.gone
              : words.unshared
            : list?.beside && list.items.length === 0
              ? words.beside
              : words.text
      const yes = await ask({
        title: words.title(space.name),
        text: again && seen !== before ? words.changed(text) : text,
        discard: text === words.text || text === words.unknown ? words.confirm : words.confirmAll,
        keep: words.cancel,
      })
      if (!yes) return
      if (seen !== undefined) await agree({ copies: new Map([[space.id, seen]]) })
      before = seen
      done = await setCopy(space.id, false, true)
    }
    if (done !== 'done') sayNotKept(done, () => openSettings('storage'))
  }
  return {
    action: {
      key: 'keep',
      label: tk.keep,
      checked: kept,
      disabled: copy?.state === 'removing',
      run: () => void run(),
    },
    question,
  }
}
