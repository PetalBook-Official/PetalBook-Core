import { t } from '@/i18n'
import { blocksOf, type Field, type Row } from './conflictCompare'

const none = () => <span className="text-muted-foreground">{t.conflict.none}</span>

const line = 'border-l-4 pr-2.5 pl-1.5 whitespace-pre-wrap break-words'

// One of the two copies: the header fields it is given, and its lines of the text.
export function ConflictVersion({
  heading,
  side,
  fields,
  rows,
}: {
  heading: string
  side: 'mine' | 'theirs'
  fields: Field[]
  // Absent when the text is the same in both and only differences are asked for.
  rows?: Row[]
}) {
  return (
    <section className="flex min-w-0 flex-col gap-2 rounded-lg border p-3">
      <h3 className="text-sm font-medium">{heading}</h3>
      {fields.map((f) => (
        <div key={f.key} className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-2 text-sm">
          <span className="min-w-0 break-words text-muted-foreground">{f.label}</span>
          <span className="max-h-24 min-w-0 overflow-auto break-words">{f[side] || none()}</span>
        </div>
      ))}
      {rows && (
        <>
          <div className="text-sm text-muted-foreground">{t.conflict.body_}</div>
          {/* Plain Markdown text: it is the file's content, shown as written. */}
          <div
            data-body
            className="max-h-40 overflow-auto rounded-md bg-muted py-2 font-mono text-xs leading-relaxed md:max-h-[45dvh]"
          >
            {rows.length === 0 && <div className="px-2.5">{none()}</div>}
            {blocksOf(rows).map((block, i) =>
              block.kind === 'gap' ? (
                <div
                  key={i}
                  data-gap
                  className="my-1 border-y border-dashed px-2.5 py-1 text-center font-sans text-muted-foreground"
                >
                  {t.conflict.skipped(block.count)}
                </div>
              ) : block.kind === 'line' ? (
                <div key={i} className={`${line} border-transparent`}>
                  {block.text || ' '}
                </div>
              ) : (
                <div key={i} data-differs className={`${line} border-primary bg-primary/10 py-1`}>
                  <span className="sr-only">{t.conflict.onlyHere}</span>
                  {block.lines.map((text, k) => (
                    <div key={k} data-line>
                      {text || ' '}
                    </div>
                  ))}
                </div>
              ),
            )}
          </div>
        </>
      )}
    </section>
  )
}
