// The five callouts of GitHub: a quote whose first line is `[!NOTE]` (or another of the kinds) and nothing else. In the
// editor it is a quote with an `alert`, which holds the word as it was written, so that `[!note]` stays that.

import { t } from '@/i18n'
import type { DocJSON, MdNode } from './types'

export const ALERT_KINDS = ['note', 'tip', 'important', 'warning', 'caution'] as const
export type AlertKind = (typeof ALERT_KINDS)[number]

export const alertKind = (word: unknown): AlertKind | null => {
  const kind = typeof word === 'string' ? word.toLowerCase() : ''
  return (ALERT_KINDS as readonly string[]).includes(kind) ? (kind as AlertKind) : null
}

const FIRST_LINE = /^\[!([a-z]+)\](?:\n|$)/i

// The word of a quote's first line, and the quote's blocks without that line; null for any other quote. `\[!NOTE]` is
// text: the source is asked, as the tree has the same words for both.
export function takeAlert(quote: MdNode, source: string): { alert: string; children: MdNode[] } | null {
  const [first, ...rest] = quote.children ?? []
  const text = first?.type === 'paragraph' ? first.children?.[0] : undefined
  if (text?.type !== 'text') return null
  const line = FIRST_LINE.exec(text.value)
  if (!line || !alertKind(line[1]) || source[text.position?.start?.offset ?? -1] !== '[') return null
  const value = text.value.slice(line[0].length)
  const more = first.children!.slice(1)
  // Something else stands on the same line.
  if (!line[0].endsWith('\n') && more.length > 0) return null
  const children = value ? [{ ...text, value }, ...more] : more
  if (children.length > 0) return { alert: line[1], children: [{ ...first, children }, ...rest] }
  return { alert: line[1], children: rest.length > 0 ? rest : [{ ...first, children: [] }] }
}

// The same line before the blocks of a quote.
export function putAlert(alert: string, children: MdNode[]): MdNode[] {
  const line = `[!${alert}]`
  const [first, ...rest] = children
  if (first?.type === 'paragraph' && first.children?.length)
    return [{ ...first, children: [{ type: 'html', value: `${line}\n` }, ...first.children] }, ...rest]
  return [{ type: 'paragraph', children: [{ type: 'html', value: line }] }, ...children]
}

// What the element of a callout says of itself: the style draws its name and its color.
export const alertAttributes = (alert: unknown): { 'data-alert'?: AlertKind; 'data-alert-name'?: string } => {
  const kind = alertKind(alert)
  return kind ? { 'data-alert': kind, 'data-alert-name': t.alerts[kind] } : {}
}

export const alertOf = (node: DocJSON): AlertKind | null => alertKind(node.attrs?.alert)
