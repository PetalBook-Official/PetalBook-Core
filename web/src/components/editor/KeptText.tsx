import { Button } from '@/components/ui/button'
import { CopyText } from '@/components/sharing/LostBar'
import { t } from '@/i18n'

// The person's own unsaved text of a page that is gone: put into a new page where they may make one, else copied.
export function KeptText({
  heading,
  help,
  title,
  text,
  action,
  onRecover,
  busy,
}: {
  heading: string
  help?: string
  title?: string
  // The body as Markdown.
  text: () => string
  // What the button says where the new page goes somewhere else than beside the old one.
  action?: string
  onRecover?: () => void
  busy?: boolean
}) {
  const preview = text().slice(0, 400)
  return (
    <section data-slot="kept-text" className="w-full rounded-lg border p-4 text-left">
      <h2 className="text-sm font-medium">{heading}</h2>
      {help && <p className="mt-1 text-xs text-muted-foreground">{help}</p>}
      {(title || preview) && (
        <div className="mt-3 rounded-md bg-muted p-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words">
          {title && <div className="mb-1 font-medium">{title}</div>}
          {preview}
        </div>
      )}
      <div className="mt-3">
        {onRecover ? (
          <Button size="sm" busy={busy && t.editor.recovering} onClick={onRecover}>
            {action ?? t.editor.recover}
          </Button>
        ) : (
          <CopyText text={() => [title, text()].filter(Boolean).join('\n\n')} size="sm" />
        )}
      </div>
    </section>
  )
}
