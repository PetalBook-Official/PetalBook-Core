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
import { languages } from '@/i18n'
import { tan } from '@/i18n/announcements'

export const languageName = (code: string) => languages.find((l) => l.code === code)?.name ?? code

// Which language's text is shown: a menu, however many the server offers. Each says whether it has a text and which is
// the default; `onDefault` offers to make the one shown the default.
export function LanguageSelect({
  value,
  onChange,
  codes,
  standard,
  missing,
  onDefault,
}: {
  value: string
  onChange: (code: string) => void
  codes: readonly string[]
  standard: string
  missing: (code: string) => boolean
  onDefault?: () => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            data-slot="announcement-language"
            aria-label={`${tan.editor.language}: ${languageName(value)}`}
          />
        }
      >
        <span lang={value}>{languageName(value)}</span>
        {missing(value) && <span className="text-xs text-muted-foreground">{tan.editor.missing}</span>}
        <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-52">
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(String(v))}>
          {codes.map((c) => (
            <DropdownMenuRadioItem key={c} value={c} className="min-h-10" closeOnClick>
              <span lang={c} className="min-w-0 flex-1 truncate">
                {languageName(c)}
              </span>
              <span className="text-xs text-muted-foreground">
                {[c === standard && tan.editor.isDefault, missing(c) && tan.editor.missing].filter(Boolean).join(' · ')}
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
