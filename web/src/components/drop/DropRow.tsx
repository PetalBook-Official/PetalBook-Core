import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  AlignLeft,
  Check,
  Copy,
  Download,
  FileText,
  Image as ImageIcon,
  Inbox,
  Link as LinkIcon,
  Pin,
  PinOff,
  Trash2,
} from 'lucide-react'
import { dropFileUrl } from '@/api/client'
import type { DropItem } from '@/api/types'
import { shortcutText } from '@/components/editor/shortcuts'
import { Button, buttonVariants } from '@/components/ui/button'
import { formatBytes } from '@/lib/bytes'
import { absoluteTime, relativeTime } from '@/lib/time'
import { tdr } from '@/i18n/drop'
import { copyText, selectContents } from './clipboard'
import { isShown, safeHref } from './helpers'
import { CARD_EDGE } from '@/lib/density'
import { Rows, Swap } from '@/components/ui/motion'

// A text is shown in full to copy; a long one is folded to a few lines until asked.
const FOLD_LINES = 6
const FOLD_CHARS = 400
const isLong = (s: string) => s.length > FOLD_CHARS || s.split('\n').length > FOLD_LINES

// Every kind has its icon, in the same place and the same size.
function KindIcon({ kind, picture }: { kind: DropItem['kind']; picture: boolean }) {
  const Icon = kind === 'link' ? LinkIcon : kind === 'file' ? (picture ? ImageIcon : FileText) : AlignLeft
  return <Icon className="size-3.5 shrink-0" aria-hidden="true" data-slot="kind-icon" />
}

export interface RowActions {
  pin: (id: string, pinned: boolean) => void
  remove: (id: string) => void
  toInbox: (id: string) => void
  busy: boolean
  // Which request is running: `pin:`, `inbox:` or `remove:`, then the item.
  running: string
}

// One item: what it is (always as plain text), and one tap each for copying it, downloading it, pinning, moving it to the
// inbox and deleting it. Delete asks a second tap, since there is no way back.
export function DropRow({ item, actions }: { item: DropItem; actions: RowActions }) {
  const [copied, setCopied] = useState(false)
  const [open, setOpen] = useState(false)
  const [sure, setSure] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  // The second tap of Delete is asked for a few seconds only.
  useEffect(() => {
    if (!sure) return
    const timer = setTimeout(() => setSure(false), 4000)
    return () => clearTimeout(timer)
  }, [sure])
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1600)
    return () => clearTimeout(timer)
  }, [copied])

  const copyable = item.kind === 'text' ? item.text : item.kind === 'link' ? item.url : undefined
  const copy = async () => {
    if (copyable === undefined) return
    if (await copyText(copyable)) {
      setCopied(true)
      toast.success(tdr.item.copied, { duration: 1500 })
    } else {
      // The browser would not: what is shown is selected, for the person to copy by hand.
      setOpen(true)
      requestAnimationFrame(() => selectContents(body.current?.querySelector('[data-copy-source]') ?? null))
      toast.message(tdr.item.copyFailed(shortcutText('Mod-c')))
    }
  }
  const long = item.kind === 'text' && isLong(item.text ?? '')
  const href = safeHref(item.url)
  const when = tdr.item.when(relativeTime(item.created))
  const kindLabel = item.kind === 'file' ? (isShown(item.type) ? tdr.item.image : tdr.item.file) : tdr.item[item.kind]
  const cell = 'size-8'

  return (
    <li
      data-drop-item={item.id}
      data-kind={item.kind}
      data-pinned={item.pinned ? 'true' : 'false'}
      // (On a phone it always has the room of a card with a button of a ground in it: Delete becomes one when it asks.)
      className={`rounded-xl border bg-card p-3 text-card-foreground ${CARD_EDGE} max-md:py-(--press-under)`}
    >
      <div className="mb-1.5 flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
        <KindIcon kind={item.kind} picture={item.kind === 'file' && isShown(item.type)} />
        <span className="font-medium">{kindLabel}</span>
        <span aria-hidden="true">·</span>
        <time dateTime={item.created} title={absoluteTime(item.created)} className="truncate">
          {when}
        </time>
        {item.pinned && (
          <span className="pb-fade ml-auto inline-flex shrink-0 items-center gap-1 text-brand" data-slot="pinned">
            <Pin className="size-3.5" aria-hidden="true" />
            {tdr.item.pinned}
          </span>
        )}
      </div>

      <div ref={body} className="min-w-0 text-sm">
        {item.kind === 'text' && (
          <div>
            <Swap on={open ? 'all' : 'some'}>
              <p
                data-copy-source
                className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${long && !open ? 'line-clamp-6' : ''}`}
              >
                {item.text}
              </p>
            </Swap>
            {long && (
              <button
                type="button"
                className="mt-1 inline-flex min-h-8 items-center text-xs text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50 touch-hit"
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
              >
                {open ? tdr.item.showLess : tdr.item.showMore}
              </button>
            )}
          </div>
        )}
        {item.kind === 'link' && (
          <div className="min-w-0">
            {item.title && <p className="font-medium [overflow-wrap:anywhere]">{item.title}</p>}
            {href ? (
              <a
                data-copy-source
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="touch-hit-y text-primary underline-offset-4 [overflow-wrap:anywhere] hover:underline"
              >
                {item.url}
              </a>
            ) : (
              <p data-copy-source className="[overflow-wrap:anywhere]">
                {item.url}
              </p>
            )}
          </div>
        )}
        {item.kind === 'file' && (
          <div className="min-w-0">
            {isShown(item.type) && (
              <img
                src={dropFileUrl(item.id, true)}
                alt={item.name ?? ''}
                loading="lazy"
                className="mb-2 max-h-56 max-w-full rounded-md border bg-muted/30 object-contain"
              />
            )}
            <p className="font-medium [overflow-wrap:anywhere]">{item.name}</p>
            <p className="text-xs text-muted-foreground">{formatBytes(item.bytes)}</p>
          </div>
        )}
      </div>

      {/* On a touch screen the buttons are big and drawn by their icons alone: their room is taken back, so an icon stands where the text does. */}
      <Rows
        as="div"
        className="mt-2 flex flex-wrap pointer-coarse:-mx-2 pointer-coarse:mt-1 pointer-coarse:-mb-2 items-center gap-1"
        role="group"
        aria-label={kindLabel}
      >
        {copyable !== undefined && (
          <Button
            variant="ghost"
            size="icon"
            className={cell}
            aria-label={copied ? tdr.item.copied : tdr.item.copy}
            title={tdr.item.copy}
            onClick={() => void copy()}
          >
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          </Button>
        )}
        {item.kind === 'file' && (
          <a
            href={dropFileUrl(item.id)}
            download={item.name}
            aria-label={tdr.item.download}
            title={tdr.item.download}
            className={buttonVariants({ variant: 'ghost', size: 'icon', className: cell })}
          >
            <Download aria-hidden="true" />
          </a>
        )}
        <Button
          variant="ghost"
          size="icon"
          className={cell}
          aria-label={item.pinned ? tdr.item.unpin : tdr.item.pin}
          aria-pressed={item.pinned}
          title={item.pinned ? tdr.item.unpin : tdr.item.pin}
          busy={actions.running === `pin:${item.id}` && (item.pinned ? tdr.item.unpin : tdr.item.pin)}
          disabled={actions.busy}
          onClick={() => actions.pin(item.id, !item.pinned)}
        >
          {item.pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className={cell}
          aria-label={tdr.item.toInbox}
          title={tdr.item.toInbox}
          busy={actions.running === `inbox:${item.id}` && tdr.item.toInbox}
          disabled={actions.busy}
          onClick={() => actions.toInbox(item.id)}
        >
          <Inbox aria-hidden="true" />
        </Button>
        <span className="min-w-0 flex-1 pointer-coarse:hidden" />
        {/* A line of its own for a mouse; on a touch screen it stands between the actions and Delete, while it has
            room there. */}
        <p
          className="min-w-0 flex-1 basis-24 px-1 text-xs [overflow-wrap:anywhere] text-muted-foreground pointer-fine:order-last pointer-fine:basis-full pointer-fine:px-0"
          data-slot="expires"
        >
          {item.expires ? tdr.item.expires(relativeTime(item.expires)) : tdr.item.keeps}
        </p>
        {sure ? (
          <Button
            key="sure"
            variant="destructive"
            busy={actions.running === `remove:${item.id}` && tdr.item.deleteSure}
            disabled={actions.busy}
            onClick={() => actions.remove(item.id)}
          >
            <Trash2 aria-hidden="true" />
            {tdr.item.deleteSure}
          </Button>
        ) : (
          <Button
            key="delete"
            variant="ghost"
            size="icon"
            className={`${cell} text-muted-foreground hover:text-destructive`}
            aria-label={tdr.item.delete}
            title={tdr.item.delete}
            busy={actions.running === `remove:${item.id}` && tdr.item.delete}
            disabled={actions.busy}
            onClick={() => setSure(true)}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        )}
      </Rows>
    </li>
  )
}
