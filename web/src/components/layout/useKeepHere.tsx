import type { ReactNode } from 'react'
import type { SpaceInfo } from '@/api/types'
import { useOpenSettings } from '@/components/settings/useSettings'
import { useQuestion } from '@/components/ui/question'
import { useCopies } from '@/hooks/use-copies'
import { tk } from '@/i18n/kept'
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
    if (done === 'unsent') {
      const words = tk.remove
      beforeAsk?.()
      const yes = await ask({
        title: words.title(space.name),
        text: words.text,
        discard: words.confirm,
        keep: words.cancel,
      })
      if (!yes) return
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
