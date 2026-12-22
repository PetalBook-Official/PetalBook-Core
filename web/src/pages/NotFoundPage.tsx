import { useEffect } from 'react'
import { Link } from 'react-router'
import { forgetSpace, useActiveSpace } from '@/api/hooks'
import { t } from '@/i18n'
import { Quietly, SendFeedbackButton } from '@/components/feedback/SendFeedbackButton'
import { TopBar } from '@/components/layout/TopBar'
import { useHasSidebar } from '@/components/ui/sidebar'
import { spaceUrls } from '@/lib/urls'
import { usePlaceGone } from '@/lib/navPlaces'

export function NotFoundPage({ message = t.notFound }: { message?: string }) {
  const { id, spaces, resolving } = useActiveSpace()
  usePlaceGone()
  // Also a page of its own, outside the app (/rules and /report where there are none): the top bar is the app's.
  const inApp = useHasSidebar()
  // A space in the address that is none of the person's (gone, or never theirs)
  // is no way back: its home is this page again. The list's first space is, and the
  // gone one is not remembered as the last one used any more.
  const known = !!id && spaces.some((s) => s.id === id)
  useEffect(() => {
    if (id && !resolving && !known) forgetSpace(id)
  }, [id, resolving, known])
  // On its own it has no bar above it to name the page: the message is its heading.
  const Message = inApp ? 'p' : 'h1'
  const body = (
    <div className="py-24 text-center">
      <Message className="text-muted-foreground">{message}</Message>
      <Link
        to={id && known ? spaceUrls(id).home() : '/'}
        className="mt-3 inline-flex items-center text-sm text-brand underline underline-offset-4"
      >
        {t.editor.backToList}
      </Link>
      <div className="mt-4 flex justify-center">
        <Quietly>
          <SendFeedbackButton />
        </Quietly>
      </div>
    </div>
  )
  if (!inApp) return <main>{body}</main>
  return (
    <>
      <TopBar />
      {body}
    </>
  )
}
