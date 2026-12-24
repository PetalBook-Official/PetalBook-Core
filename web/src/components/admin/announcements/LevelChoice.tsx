import { useRef, type KeyboardEvent } from 'react'
import type { AnnouncementKind } from '@/api/announcements'
import { colorOf, KINDS, LevelIcon, LOOK } from '@/components/announcements/levels'
import { tan } from '@/i18n/announcements'

// The level, as three large choices; the one chosen wears its color. One stop for Tab, and the arrow keys move it.
export function LevelChoice({ value, onChange }: { value: AnnouncementKind; onChange: (k: AnnouncementKind) => void }) {
  const group = useRef<HTMLDivElement>(null)
  const onKey = (e: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!by) return
    e.preventDefault()
    const to = (KINDS.indexOf(value) + by + KINDS.length) % KINDS.length
    onChange(KINDS[to]!)
    ;(group.current?.children[to] as HTMLElement | undefined)?.focus()
  }
  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label={tan.editor.level}
      data-slot="announcement-level"
      onKeyDown={onKey}
      className="grid grid-cols-3 gap-2"
    >
      {KINDS.map((k) => {
        const on = k === value
        return (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            title={tan.kindHelp[k]}
            data-value={k}
            onClick={() => onChange(k)}
            className={`flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg text-sm font-medium inset-ring-[1.5px] outline-none transition-[color,background-color,box-shadow] duration-fast focus-visible:ring-3 focus-visible:ring-ring/50 motion-reduce:transition-none ${on ? `${LEVEL_ON[k]}` : 'bg-muted/70 text-foreground inset-ring-transparent hover:bg-muted'}`}
          >
            <LevelIcon kind={k} className={on ? LOOK[colorOf(k)].tint : 'text-muted-foreground'} />
            <span className="truncate">{tan.kinds[k]}</span>
          </button>
        )
      })}
    </div>
  )
}

const LEVEL_ON: Record<AnnouncementKind, string> = {
  general: 'bg-info-soft text-info-text inset-ring-current/50',
  warning: 'bg-warning-soft text-warning-text inset-ring-current/50',
  urgent: 'bg-danger-soft text-danger-text inset-ring-current/50',
}
