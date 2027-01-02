import { useEffect, useState, type ReactNode } from 'react'
import type { SpaceInfo } from '@/api/types'
import { changeLines, lookUpNames, unnamedLine, type ChangeLine } from '@/components/device/changeLines'
import { WithChange, withChangeWide } from '@/components/device/WithChange'
import { useOpenSettings } from '@/components/settings/useSettings'
import { Disclosure } from '@/components/ui/disclosure'
import { useQuestion } from '@/components/ui/question'
import { useCopies } from '@/hooks/use-copies'
import { tk } from '@/i18n/kept'
import { agree, copyOf, deviceCopies, readCopies, seenOf } from '@/lib/deviceCopies'
import { useFeature } from '@/lib/features'
import { isOn } from '@/lib/known'
import { sayNotKept } from '@/lib/keepAsked'
import { setCopy } from '@/lib/shell'
import { besideLine, NAMED } from './signOutAsk'
import { UnsentList } from './UnsentList'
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
        around: Around,
        className: withChangeWide,
        details: seen !== null && list && list.items.length > 0 && (
          <Disclosure
            label={tk.signOut.view}
            className="grid justify-items-start gap-2"
            buttonClassName="text-sm text-muted-foreground"
          >
            <Lost
              key={seen}
              space={space}
              lines={changeLines(space.id, list.items)}
              beside={Math.max(copyOf(space.id)?.aside ?? 0, list.beside ?? 0)}
              unsent={copyOf(space.id)?.unsent ?? 0}
            />
          </Disclosure>
        ),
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

// (Outside of the hook, so that it is the same one each time it is drawn.)
const Around = ({ children }: { children: ReactNode }) => <WithChange back={tk.diff.leave}>{children}</WithChange>

// Every change that would be deleted, once the person asks, as at the sign-out. It is what the question was asked about:
// what comes meanwhile is asked about again.
function Lost({
  space,
  lines,
  beside,
  unsent,
}: {
  space: SpaceInfo
  lines: ChangeLine[]
  // So many texts and files are kept beside the space.
  beside: number
  unsent: number
}) {
  const [, found] = useState(0)
  useEffect(() => {
    let here = true
    void lookUpNames(
      lines,
      () => here,
      () => found((n) => n + 1),
    )
    return () => void (here = false)
  }, [lines])
  const texts = [
    ...(beside > 0 ? [besideLine(space.id, tk.signOut.aside(beside, space.name), `${beside}`)] : []),
    ...lines.map((x) => x.text),
    ...(unsent > lines.length ? [unnamedLine(space.id)] : []),
  ]
  return <UnsentList first={texts.slice(0, NAMED)} others={texts.slice(NAMED)} label={tk.list.title} folded={false} />
}
