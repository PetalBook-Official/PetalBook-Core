import { tmx } from '@/i18n/myExports'

// What a finished export could not include: how many attachments, and which when it is opened. Nothing for one that has
// everything.
export function ExportLacks({ missing, warnings, slot }: { missing: number; warnings: string[]; slot: string }) {
  if (missing === 0 && warnings.length === 0) return null
  return (
    <details className="pb-fade mt-1 max-w-full text-xs whitespace-normal text-warning-text" data-slot={slot}>
      <summary className="cursor-pointer touch-hit-y">{missing > 0 ? tmx.missing(missing) : tmx.warnings}</summary>
      <ul className="mt-1 max-h-60 list-disc space-y-0.5 overflow-y-auto pl-5 text-muted-foreground">
        {warnings.map((w, i) => (
          <li key={i} className="[overflow-wrap:anywhere]">
            {w}
          </li>
        ))}
      </ul>
      {missing > 0 && <p className="mt-1 text-muted-foreground">{tmx.missingList}</p>}
    </details>
  )
}
