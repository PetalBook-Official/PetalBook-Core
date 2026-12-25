import { useSpacePermissions } from '@/api/hooks'
import { useFileOps } from '@/components/files/FileOps'
import { usePageStyle } from '@/lib/icons/useStyles'
import { t } from '@/i18n'
import { onButton } from '@/i18n/menuWords'
import { PageIcon } from './PageIcon'

// The icon at the head of a page: the page's own, else its type's. It stands on the title's line, before the title;
// where the person may write, it opens the picker. A page with no icon has a button for one in the row above the title
// (editor/PageHead, TitleRow).
export function PageHeaderIcon({
  id,
  folder,
  label,
  icon,
  color,
  effectiveType,
}: {
  id: string
  folder: string
  label: string
  icon?: string
  color?: string
  effectiveType?: string
}) {
  const ops = useFileOps()
  const { write } = useSpacePermissions()
  const style = usePageStyle(!!effectiveType && !icon)({ icon, color, effectiveType })
  if (!style.icon) return null
  const open = () => ops?.setStyle({ kind: 'page', id, folder, label })
  return <HeadIcon icon={style.icon} color={style.color} onClick={write && ops ? open : undefined} />
}

export function HeadIcon({ icon, color, onClick }: { icon: string; color?: string; onClick?: () => void }) {
  const glyph = <PageIcon icon={icon} color={color} className="size-8" emojiSize="1.75rem" />
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      aria-label={onButton(t.icons.menu)}
      title={onButton(t.icons.menu)}
      data-slot="page-icon"
      className="flex size-11 shrink-0 items-center justify-center rounded-lg outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {glyph}
    </button>
  ) : (
    <div data-slot="page-icon" className="flex size-11 shrink-0 items-center justify-center">
      {glyph}
    </div>
  )
}
