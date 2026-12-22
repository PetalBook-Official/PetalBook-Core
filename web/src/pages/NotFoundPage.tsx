import { useEffect } from 'react'
import { Link } from 'react-router'
import { forgetSpace, useActiveSpace } from '@/api/hooks'
import { t } from '@/i18n'
import { Quietly, SendFeedbackButton } from '@/components/feedback/SendFeedbackButton'
import { TopBar } from '@/components/layout/TopBar'
import { spaceUrls } from '@/lib/urls'
import { usePlaceGone } from '@/lib/navPlaces'

export function NotFoundPage({ message = t.notFound }: { message?: string }) {
  const { id, spaces, resolving } = useActiveSpace()
  usePlaceGone()
  // A space in the address that is none of the person's (gone, or never theirs)
  // is no way back: its home is this page again. The list's first space is, and the
  // gone one is not remembered as the last one used any more.
  const known = !!id && spaces.some((s) => s.id === id)
  useEffect(() => {
    if (id && !resolving && !known) forgetSpace(id)
  }, [id, resolving, known])
  return (
    <>
      <TopBar />
      <div className="py-24 text-center">
        <p className="text-muted-foreground">{message}</p>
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
    </>
  )
}
