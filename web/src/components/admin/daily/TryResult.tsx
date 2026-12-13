import type { DailyTryResult } from '@/api/types'
import { d, localised } from './words'

// What the interface answered, as it came and as the paths read it; a path that found nothing in the text says so.
export function TryResult({ result }: { result: DailyTryResult }) {
  const q = result.quote
  const rows: [string, string | undefined, string][] = [
    [d.fieldText, q?.text, 'text'],
    [d.fieldSource, q?.source, 'source'],
    [d.fieldAuthor, q?.author, 'author'],
    [d.fieldLink, q?.link, 'link'],
  ]
  const errors = result.pathErrors ?? []
  const ok = result.ok
  return (
    <div className="grid min-w-0 grid-cols-1 gap-2 text-sm" data-slot="try-result" role="status">
      <p className={`break-words ${ok ? 'text-green-700 dark:text-green-400' : 'text-destructive'}`}>
        {ok
          ? d.tryOk(result.status ?? 200)
          : (localised(result.error ? { ...result, code: result.error } : undefined) ?? result.message ?? d.tryFailed)}
      </p>
      {result.url && <p className="font-mono text-xs break-all text-muted-foreground">{result.url}</p>}
      {result.raw !== undefined && (
        <div className="min-w-0">
          <p className="text-xs font-medium">{d.tryRaw}</p>
          <pre className="max-h-48 max-w-full overflow-auto rounded-md border bg-background p-2 text-xs whitespace-pre">
            {result.raw}
            {result.rawTruncated ? ' …' : ''}
          </pre>
        </div>
      )}
      {(q || errors.length > 0) && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
          {rows.map(([label, value, key]) => {
            const pe = errors.find((x) => x.field === key)
            const err = pe ? (localised(pe) ?? pe.message) : undefined
            if (value === undefined && !err) return null
            return (
              <div key={key} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className={`break-words ${err ? 'text-destructive' : ''}`}>{err ?? value}</dd>
              </div>
            )
          })}
        </dl>
      )}
    </div>
  )
}
