import { useState } from 'react'
import { Building2 } from 'lucide-react'
import type { Avatar as AvatarData } from '@/api/types'
import { avatarOf } from '@/lib/avatar'
import { cn } from 'cn'

type InitialsAvatar = { initials: string; colour: number }
export type AvatarSize = 20 | 24 | 32 | 40 | 64 | 96

// The letters keep to their circle where the system makes all text larger, sizes in pixels too (Android): they are
// drawn as much smaller as a line of them came out larger (`1lh`: Android's web view enlarges the text and not `1em`). Where lengths cannot be divided the rule is left out.
function Letters({ size, children }: { size: number; children: string }) {
  return (
    <span className="leading-none whitespace-nowrap" style={{ transform: `scale(min(1, ${size}px / 1lh))` }}>
      {children}
    </span>
  )
}

// A person's picture, or the default: their initials on one of twelve colors (index.css, --avatar-N-bg/-fg; they
// keep their contrast in both themes). `avatar` is what the server sent; a list that carries none gets the default
// made here by the server's own rules (lib/avatar). With a name beside it the picture is decoration (`alt=""`), alone
// it says whose it is. A picture that cannot load falls back to the initials.
export function Avatar({
  id,
  name,
  username,
  avatar,
  size = 32,
  beside = true,
  className,
}: {
  id: string
  name: string
  username?: string
  avatar?: AvatarData
  size?: AvatarSize
  // Whether the name is written beside it (the usual case): then the picture says nothing of its own.
  beside?: boolean
  className?: string
}) {
  const shown = avatarOf({ id, name, username, avatar })
  const [broken, setBroken] = useState<string | null>(null)
  const box = { width: size, height: size }
  if ('url' in shown && broken !== shown.url)
    return (
      <img
        src={shown.url}
        alt={beside ? '' : name}
        loading="lazy"
        decoding="async"
        width={size}
        height={size}
        style={box}
        data-slot="avatar"
        onError={() => setBroken(shown.url)}
        className={cn('shrink-0 rounded-full bg-muted object-cover', className)}
      />
    )
  const { initials, colour: color } = 'initials' in shown ? shown : (avatarOf({ id, name, username }) as InitialsAvatar)
  const n = Array.from(initials).length
  // One letter fits the circle at half its size; two letters, or two Han characters side by side (0.8 of the width,
  // well inside the circle's chord at that height), at 0.4.
  const fontSize = Math.max(9, Math.round(size * (n === 1 ? 0.5 : 0.4)))
  const c = (Number.isInteger(color) ? Math.abs(color) % 12 : 0) + 1
  return (
    <span
      {...(beside ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name })}
      data-slot="avatar"
      data-color={c - 1}
      style={{ ...box, fontSize, background: `var(--avatar-${c}-bg)`, color: `var(--avatar-${c}-fg)` }}
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full leading-none font-medium select-none',
        className,
      )}
    >
      <Letters size={fontSize}>{initials}</Letters>
    </span>
  )
}

// An organization's logo: a rounded square, the picture they gave, else (with `letter`) the first letter of the name
// or the organization icon. Decoration when the name is beside it.
export function OrgLogo({
  logo,
  name,
  size = 24,
  beside = true,
  letter = false,
  className,
}: {
  logo?: { url: string } | null
  name: string
  // 28 px is the square of the space menu.
  size?: AvatarSize | 28
  beside?: boolean
  letter?: boolean
  className?: string
}) {
  const [broken, setBroken] = useState<string | null>(null)
  const box = { width: size, height: size }
  const round = size >= 64 ? 'rounded-xl' : size >= 32 ? 'rounded-lg' : 'rounded-md'
  if (logo && broken !== logo.url)
    return (
      <img
        src={logo.url}
        alt={beside ? '' : name}
        loading="lazy"
        decoding="async"
        width={size}
        height={size}
        style={box}
        data-slot="org-logo"
        onError={() => setBroken(logo.url)}
        className={cn('shrink-0 bg-muted object-cover', round, className)}
      />
    )
  const first = Array.from(name.trim())[0]?.toUpperCase() ?? '?'
  const fontSize = Math.max(9, Math.round(size * 0.5))
  return (
    <span
      {...(beside ? { 'aria-hidden': true } : { role: 'img', 'aria-label': name })}
      data-slot="org-logo"
      style={{ ...box, fontSize }}
      className={cn(
        'flex shrink-0 items-center justify-center bg-muted font-medium text-muted-foreground select-none',
        round,
        className,
      )}
    >
      {letter ? (
        <Letters size={fontSize}>{first}</Letters>
      ) : (
        <Building2 style={{ width: size * 0.6, height: size * 0.6 }} aria-hidden="true" />
      )}
    </span>
  )
}
