import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import { FilePlus2, PenLine } from 'lucide-react'
import { useActiveSpace, useUrls } from '@/api/hooks'
import { Spinner } from '@/components/common'
import { useFileOps } from '@/components/files/FileOps'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { baseName, pathAfter } from '@/lib/folders'
import { chooseInShell, choosesInShell, shellIdentity } from '@/lib/shell'
import { edgePadding, useShellBarPlace } from '@/lib/windowEdges'
import { cn } from '@/lib/utils'
import { t } from '@/i18n'
import { tnav } from '@/i18n/nav'
import { useQuickCapture } from './QuickCapture'

// What New in the bar of a phone offers: a page, or a quick note. There is one list of what can be made, and it is this
// one. A shell that has a menu of its own for it shows it (a page cannot draw an iPhone's glass); else the web
// draws it, over a shell's own bar too, in the shapes of the system it is on.

// From the bar, as from the other floating bars (ui/floatingGap).
const GAP = 10

const LOOKS: Record<string, { box: string; row: string }> = {
  ios: { box: 'rounded-[22px] p-1.5 shadow-xl', row: 'rounded-[16px]' },
  android: { box: 'rounded-[16px] px-0 py-2 shadow-lg', row: 'rounded-none px-4' },
}
const WEB = { box: 'rounded-xl p-1.5 shadow-lg', row: 'rounded-lg' }

// New in the bar the web draws; in one a shell draws, where New is: the middle of the bar, at the bottom or at a side.
const entry = () => document.querySelector<HTMLElement>('[data-slot="bottom-bar"] [data-nav="new"]')
function inShellsBar(side: boolean): DOMRect {
  const { left = 0, right = 0, bottom = 0 } = edgePadding() ?? {}
  if (!side) {
    const rest = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--shell-rest')) || bottom
    return new DOMRect(window.innerWidth / 2, window.innerHeight - rest, 0, 0)
  }
  return new DOMRect(left >= right ? left : window.innerWidth - right, window.innerHeight / 2, 0, 0)
}

// A press on New while this is open closes it as it goes down, and its click would open it again.
const onEntry = (e: Event) => {
  const box = entry()?.getBoundingClientRect()
  const at = e instanceof MouseEvent ? e : 'touches' in e ? (e as TouchEvent).changedTouches[0] : undefined
  return !!box && !!at && at.clientX >= box.left && at.clientX <= box.right && at.clientY >= box.top
}

export function NewMenu({
  open,
  onOpenChange,
}: {
  open: boolean
  // `byEntry`: closed by a press on New itself.
  onOpenChange: (open: boolean, byEntry?: boolean) => void
}) {
  const { pathname } = useLocation()
  const urls = useUrls()
  const ops = useFileOps()
  const capture = useQuickCapture()
  const { id, spaces } = useActiveSpace()
  const space = spaces.find((s) => s.id === id)
  const beside = useShellBarPlace() === 'side'
  const [making, setMaking] = useState(false)
  // The box of the quick note takes the focus itself, and gives it back to New.
  const handedOn = useRef(false)
  useEffect(() => {
    if (open) handedOn.current = false
  }, [open])

  // A list of a folder has its new page in it; from anywhere else it goes to the top of the space.
  const folder = pathAfter(pathname, `${urls.base}/f`) ?? ''
  const at = entry()
  const side = !at && beside ? ((edgePadding()?.left ?? 0) >= (edgePadding()?.right ?? 0) ? 'right' : 'left') : 'top'
  const look = LOOKS[shellIdentity()?.os ?? ''] ?? WEB

  const makePage = async () => {
    if (!ops || making) return
    setMaking(true)
    try {
      // It is opened, its template is asked for, or the failure is told, by the one who makes it.
      await ops.newPage(folder)
    } finally {
      setMaking(false)
      onOpenChange(false)
    }
  }
  const makeNote = () => {
    handedOn.current = true
    entry()?.focus()
    onOpenChange(false)
    // In the press itself: a phone brings its keyboard up for nothing later.
    capture.open()
  }
  const intoPage = tnav.create.pageIn(folder === '' ? (space?.name ?? '') : baseName(folder))
  const intoNote = tnav.create.noteIn(t.nav.inbox)

  // The shell's own menu; the web's where that one fails, for this time only: the next press asks the shell again.
  const [failed, setFailed] = useState(false)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setFailed(false)
  }
  const inShell = choosesInShell() && !failed
  const choose = () =>
    chooseInShell('new', [
      {
        id: 'page',
        label: tnav.create.page,
        detail: intoPage,
        icon: { ios: 'doc.badge.plus', android: 'note_add' },
        disabled: !ops,
      },
      {
        id: 'note',
        label: t.nav.quickNote,
        detail: intoNote,
        icon: { ios: 'square.and.pencil', android: 'edit_note' },
        disabled: !capture.available,
      },
    ])
  const chosen = (id: string | null) => {
    if (id === 'page') void makePage()
    else if (id === 'note') makeNote()
    else onOpenChange(false)
  }
  const latest = useRef({ choose, chosen })
  useEffect(() => {
    latest.current = { choose, chosen }
  })
  useEffect(() => {
    if (!open || !inShell) return
    let on = true
    latest.current.choose().then(
      (id) => on && latest.current.chosen(id),
      () => on && setFailed(true),
    )
    return () => {
      on = false
    }
  }, [open, inShell])
  if (inShell) return null

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(o, { reason, event }) => onOpenChange(o, reason === 'outside-press' && onEntry(event))}
    >
      <DropdownMenuContent
        anchor={at ?? { getBoundingClientRect: () => inShellsBar(beside) }}
        side={side}
        align="center"
        sideOffset={GAP}
        finalFocus={() => (handedOn.current ? false : (entry() ?? true))}
        aria-label={tnav.create.label}
        data-new-menu
        className={cn('min-w-60', look.box)}
      >
        <Choice
          icon={making ? <Spinner /> : <FilePlus2 />}
          label={tnav.create.page}
          into={intoPage}
          className={look.row}
          disabled={!ops}
          onClick={() => void makePage()}
        />
        <Choice
          icon={<PenLine />}
          label={t.nav.quickNote}
          into={intoNote}
          className={look.row}
          disabled={making || !capture.available}
          onClick={makeNote}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Choice({
  icon,
  label,
  into,
  className,
  disabled,
  onClick,
}: {
  icon: ReactNode
  label: string
  into: string
  className: string
  disabled: boolean
  onClick: () => void
}) {
  return (
    <DropdownMenuItem
      closeOnClick={false}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "min-h-14 gap-3 px-3 py-2 active:bg-accent [&_svg:not([class*='size-'])]:size-5 [&_svg]:text-muted-foreground",
        className,
      )}
    >
      {icon}
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-base leading-6">{label}</span>
        <span className="truncate text-xs leading-4 text-muted-foreground">{into}</span>
      </span>
    </DropdownMenuItem>
  )
}
