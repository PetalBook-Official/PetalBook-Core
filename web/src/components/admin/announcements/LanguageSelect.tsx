import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { tan } from '@/i18n/announcements'
import { languageName } from './conditions'

// Which language's text is shown: a menu, however many the server offers. Each says whether it has a text and which is
// the default; `onDefault` offers to make the one shown the default.
export function LanguageSelect({
  value,
  onChange,
  codes,
  standard,
  lacks,
  onDefault,
}: {
  value: string
  onChange: (code: string) => void
  codes: readonly string[]
  standard: string
  // What its text lacks, in a word or two; '' for one that is complete.
  lacks: (code: string) => string
  onDefault?: () => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            className="-mr-2.5"
            data-slot="announcement-language"
            aria-label={`${tan.editor.language}: ${languageName(value)}`}
          />
        }
      >
        <span lang={value}>{languageName(value)}</span>
        {lacks(value) && <span className="text-xs text-muted-foreground">{lacks(value)}</span>}
        <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={10} className="min-w-52">
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(String(v))}>
          {codes.map((c) => (
            <DropdownMenuRadioItem key={c} value={c} className="min-h-10" closeOnClick>
              <span lang={c} className="min-w-0 flex-1 truncate">
                {languageName(c)}
              </span>
              <span className="text-xs text-muted-foreground">
                {[c === standard && tan.editor.isDefault, lacks(c)].filter(Boolean).join(' · ')}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {onDefault && value !== standard && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="min-h-10" onClick={onDefault}>
              {tan.editor.makeDefault}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
