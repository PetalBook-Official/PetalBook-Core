import { createElement, useMemo, type ReactNode } from 'react'

// An announcement's text as the server rendered it (docs/api.md, "Announcements": "The text"). It is not put in as it
// is: it is read, and only the elements the contract names are made again, with no attribute but a list's start and a
// link's address. Anything else gives its words only, and a script or a style nothing at all.

const PLAIN: Record<string, string> = {
  P: 'leading-6',
  H2: 'pt-1 text-base font-semibold',
  H3: 'pt-1 text-sm font-semibold',
  STRONG: 'font-semibold',
  EM: 'italic',
  UL: 'list-disc space-y-1 pl-5',
  OL: 'list-decimal space-y-1 pl-5',
  LI: 'leading-6',
  CODE: 'rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]',
}
const DROPPED = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'TEMPLATE'])
const LINK = 'text-brand underline underline-offset-2 [overflow-wrap:anywhere]'

const inApp = (href: string) => /^\/(?![/\\])/.test(href)
const leaves = (href: string) => /^(https:\/\/|mailto:)/i.test(href)

function build(node: Node, key: number, onNavigate?: () => void): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent
  if (!(node instanceof Element) || DROPPED.has(node.tagName)) return null
  const children = [...node.childNodes].map((n, i) => build(n, i, onNavigate))
  const tag = node.tagName
  if (tag === 'BR') return <br key={key} />
  if (tag === 'A') {
    const href = node.getAttribute('href') ?? ''
    // Opened by its href as the server rendered it: no path is worked out here.
    if (inApp(href))
      return (
        <a key={key} href={href} className={LINK} onClick={onNavigate}>
          {children}
        </a>
      )
    if (leaves(href))
      return (
        <a key={key} href={href} target="_blank" rel="noopener noreferrer" className={LINK}>
          {children}
        </a>
      )
  }
  if (tag in PLAIN) {
    const start = tag === 'OL' ? Number(node.getAttribute('start')) || undefined : undefined
    return createElement(tag.toLowerCase(), { key, className: PLAIN[tag], start }, ...children)
  }
  return <span key={key}>{children}</span>
}

export function NoticeText({ html, lang, onNavigate }: { html: string; lang?: string; onNavigate?: () => void }) {
  const nodes = useMemo(() => [...new DOMParser().parseFromString(html, 'text/html').body.childNodes], [html])
  return (
    <div lang={lang} className="min-w-0 space-y-3 text-sm break-words select-text">
      {nodes.map((n, i) => build(n, i, onNavigate))}
    </div>
  )
}
