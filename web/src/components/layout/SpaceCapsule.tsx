import { useCallback, type ReactNode } from 'react'
import { matchPath, useLocation } from 'react-router'
import { ChevronsUpDown } from 'lucide-react'
import { useActiveSpace, useSession } from '@/api/hooks'
import type { SpaceIcon } from '@/api/types'
import { ProblemDot } from '@/components/settings/ProblemDot'
import { PlainSpace, SpaceMark } from '@/components/spaces/SpaceMark'
import { useIsMobile } from '@/hooks/use-mobile'
import { isLocalMulti } from '@/lib/localSpaces'
import { goLevel } from '@/lib/pageMotion'
import { inLocalPlace } from '@/lib/shell'
import { tpl } from '@/i18n/places'
import { SpaceMenu } from './SpaceMenu'

const MARK = 'size-[28px] shrink-0 rounded-[9px]'

// The space's own icon in a square of 28 px: a picture fills it, an emoji or a drawn icon stands on a quiet ground in
// it. A space with none, or whose picture cannot be loaded, has a book there; neither the logo nor a letter.
function Mark({ icon }: { icon: SpaceIcon | null | undefined }) {
  const box = (mark: ReactNode) => (
    <span data-icon-box="" className={`flex items-center justify-center bg-muted text-[18px] ${MARK}`}>
      {mark}
    </span>
  )
  const plain = box(<PlainSpace className="size-[18px]" />)
  if (!icon) return plain
  if ('url' in icon) return <SpaceMark icon={icon} className={MARK} fallback={plain} />
  return box(<SpaceMark icon={icon} className="size-[18px]" />)
}

// A space was chosen in the capsule's menu: the home it leads to is another page, and its capsule takes the focus. Not
// for long, should the choice end on a page without one.
let chosenAt = -Infinity
const CHOSEN_MS = 10_000
const pick = () => {
  chosenAt = performance.now()
  // Between places as deep as each other.
  goLevel()
}

const LOOK =
  'bar-button relative flex h-11 min-w-0 max-w-full touch-hit items-center gap-2 rounded-lg border border-input bg-background px-3 pl-2 text-left text-[0.9375rem]/5 font-semibold outline-none focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:bg-accent disabled:opacity-60'

// The capsule at the start of a phone's top bar on the home of a space (below 768 px, where no sidebar stands beside
// the page): the space's icon and name, and a tap switches. As the floating buttons at the end of the bar in its look
// and its distance from the side.
export function SpaceCapsule() {
  const session = useSession().data
  const { id, spaces } = useActiveSpace()
  const current = spaces.find((s) => s.id === id)
  const focus = useCallback((button: HTMLButtonElement | null) => {
    if (!button || performance.now() - chosenAt > CHOSEN_MS) return
    // After the menu that is going away has said where the focus goes.
    const frame = requestAnimationFrame(() => {
      chosenAt = -Infinity
      button.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  if (!current) return null
  const name = (
    <>
      <Mark icon={current.icon} />
      {/* In the pages of this device a line above the name says so. */}
      <span className="flex min-w-0 flex-col">
        {inLocalPlace() && (
          <span className="truncate text-xs/4 font-normal text-muted-foreground" data-slot="capsule-place">
            {tpl.onlyHere}
          </span>
        )}
        {/* A long name keeps three letters' room: with large text the bar folds Share's word before it gives that up. */}
        <span className={`truncate ${current.name.length > 3 ? 'min-w-[3em]' : 'min-w-0'}`}>{current.name}</span>
      </span>
    </>
  )
  // Where nothing can be switched to (one folder served on its own), the name alone.
  if (session?.mode !== 'accounts' && !isLocalMulti(session))
    return (
      <span data-slot="space-capsule" className={LOOK}>
        {name}
      </span>
    )
  return (
    <SpaceMenu
      buttonRef={focus}
      trigger={{
        slot: 'space-capsule',
        className: LOOK,
        onPick: pick,
        children: (
          <>
            {name}
            <ProblemDot />
            <ChevronsUpDown aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          </>
        ),
      }}
    />
  )
}

// The capsule, where a screen stands in place of a space's home (a space switched off or away): the way to another.
export function useHomeCapsule(): ReactNode {
  const phone = useIsMobile()
  const { pathname } = useLocation()
  return phone && matchPath('/s/:space', pathname) ? <SpaceCapsule /> : null
}
