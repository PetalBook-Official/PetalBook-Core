// What stands in place of a shared page that is not shown: a title, one sentence, and the way on.

import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

export function ShareNotice({
  icon: Icon,
  title,
  text,
  children,
}: {
  icon: LucideIcon
  title: string
  text: string
  // The buttons.
  children?: ReactNode
}) {
  return (
    <div
      data-slot="share-notice"
      className="pb-fade mx-auto flex w-full max-w-sm flex-col items-center gap-3 px-5 py-20 text-center"
    >
      <Icon aria-hidden="true" className="size-7 text-muted-foreground" />
      <h1 className="text-lg font-semibold break-words">{title}</h1>
      <p className="text-sm break-words text-muted-foreground">{text}</p>
      {children && <div className="mt-2 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  )
}
