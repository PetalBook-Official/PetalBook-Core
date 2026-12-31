import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Segmented } from '@/components/ui/segmented'
import { PAGE_WIDTHS, widthName, type PageWidth } from '@/lib/pageWidth'
import { t } from '@/i18n'

const DEFAULT = 'default'

// A page's own width: Standard, Wide or Full, or the person's default (the page names none). A choice is a save of the
// page's header at once, and the dialog closes: it can be undone from the page's history.
export function PageWidthDialog({
  own,
  fallback,
  onChoose,
  onClose,
}: {
  // The width the page names, null for none.
  own: PageWidth | null
  // The person's default, which a page that names none takes.
  fallback: PageWidth
  onChoose: (width: PageWidth | null) => void
  onClose: () => void
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent sheet data-slot="page-width-dialog">
        <DialogHeader>
          <DialogTitle>{t.pageWidth.title}</DialogTitle>
          <DialogDescription>{t.pageWidth.description}</DialogDescription>
        </DialogHeader>
        <Segmented
          label={t.pageWidth.choices}
          value={own ?? DEFAULT}
          onChange={(v) => onChoose(v === DEFAULT ? null : (v as PageWidth))}
          options={[
            {
              value: DEFAULT,
              label: t.pageWidth.useDefault,
              description: t.pageWidth.defaultHint(widthName(fallback)),
            },
            ...PAGE_WIDTHS.map((w) => ({
              value: w,
              label: widthName(w),
              description: t.pageWidth[`${w}Hint`],
            })),
          ]}
        />
        <p className="text-sm text-muted-foreground" data-slot="page-width-now">
          {t.pageWidth.current(widthName(own ?? fallback), own !== null)}
        </p>
      </DialogContent>
    </Dialog>
  )
}
