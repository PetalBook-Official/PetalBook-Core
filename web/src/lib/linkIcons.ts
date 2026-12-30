// The pictures of the site's links. An uncommon icon is part of a file that is loaded when it is first needed, so it would
// come a moment after its words. What such a link is drawn with is kept on the device instead, and the answer that brings
// a link is not passed on before its picture can be drawn. An icon's name says nothing of a person; it is the device's.

import { createElement } from 'react'
import type { IconNode, LucideIcon } from 'lucide-react'
import type { SiteLink } from '@/api/types'
import { CORE_ICONS } from './icons/coreIcons'
import { isIconName, loadAllIcons } from './icons/useIcons'
import { lastingStorage } from './lastingStorage'

const KEY = 'pb.linkIcons'
// More than the links a site can have.
const MOST = 60
// What an icon is drawn of. Nothing else that was written there is drawn.
const SHAPES = new Set(['path', 'circle', 'ellipse', 'line', 'polygon', 'polyline', 'rect'])

const isNode = (node: unknown): node is IconNode =>
  Array.isArray(node) &&
  node.every(
    (part) =>
      Array.isArray(part) &&
      SHAPES.has(part[0] as string) &&
      typeof part[1] === 'object' &&
      part[1] !== null &&
      Object.entries(part[1]).every(([k, v]) => !k.startsWith('on') && ['string', 'number'].includes(typeof v)),
  )

function kept(): Record<string, unknown> {
  try {
    const all = JSON.parse(lastingStorage()?.getItem(KEY) ?? '{}') as unknown
    return typeof all === 'object' && all !== null ? (all as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

const uncommon = (links: readonly Pick<SiteLink, 'icon'>[]): string[] =>
  links.map((l) => l.icon).filter((i) => isIconName(i) && !Object.hasOwn(CORE_ICONS, i))

/** What the picture of `name` is drawn of, as the device keeps it; undefined where it keeps none. */
export function keptIcon(name: string): IconNode | undefined {
  if (uncommon([{ icon: name }]).length === 0) return undefined
  const node = kept()[name]
  return isNode(node) ? node : undefined
}

// An icon's own drawing: what it gives the common frame of an icon (lucide-react keeps it nowhere else).
function drawing(icon: LucideIcon): unknown {
  const { render } = icon as unknown as { render: (props: object, ref: null) => ReturnType<typeof createElement> }
  return (render({}, null).props as { icon?: { node?: unknown } }).icon?.node
}

/** Once it resolves, the pictures of these links are drawn at once, here and after a reload. It does not fail. */
export async function readyIcons(links: readonly Pick<SiteLink, 'icon'>[] = []): Promise<void> {
  const before = kept()
  const missing = uncommon(links).filter((name) => !before[name])
  if (missing.length === 0) return
  try {
    const { ALL_ICONS } = await loadAllIcons()
    const all = ALL_ICONS as Readonly<Record<string, LucideIcon>>
    const news = missing.filter((name) => Object.hasOwn(all, name)).map((name) => [name, drawing(all[name]!)])
    const entries = [...Object.entries(before), ...news].slice(-MOST)
    lastingStorage()?.setItem(KEY, JSON.stringify(Object.fromEntries(entries as [string, unknown][])))
  } catch {
    // Offline, or no room: the icon comes when its file does.
  }
}
