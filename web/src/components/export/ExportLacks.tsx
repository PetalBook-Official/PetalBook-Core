import type { ExportLack } from '@/api/types'
import { Disclosure } from '@/components/ui/disclosure'
import { exportLackText, tmx } from '@/i18n/myExports'
import { ScrollDown } from '@/components/ui/scroll-down'

// What a finished export could not include: how many attachments, and which when it is opened. Nothing for one that has
// everything.
export function ExportLacks(props: { missing: number; warnings: string[]; lacks?: ExportLack[]; slot: string }) {
  const { missing, warnings, slot } = props
  if (missing === 0 && warnings.length === 0) return null
  // Told line for line only when each line has its own.
  const lacks = props.lacks?.length === warnings.length ? props.lacks : []
  return (
    <Disclosure
      className="pb-fade mt-1 max-w-full text-xs whitespace-normal text-warning-text"
      data-slot={slot}
      label={missing > 0 ? tmx.missing(missing) : tmx.warnings}
    >
      <ScrollDown as="ul" both className="mt-1 max-h-60 list-disc space-y-0.5 pl-5 text-muted-foreground">
        {warnings.map((w, i) => (
          <li key={i} className="[overflow-wrap:anywhere]">
            {exportLackText(w, lacks[i])}
          </li>
        ))}
      </ScrollDown>
      {missing > 0 && <p className="mt-1 text-muted-foreground">{tmx.missingList}</p>}
    </Disclosure>
  )
}
