import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { TagColorsScope } from '@/components/TagChip'
import { TopBar } from '@/components/layout/TopBar'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { spaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { AllSpacesEmpty, AllSpacesFooter, GroupHeading, MoreInSpace, useAllSpacesSearch } from './AllSpaces'
import { ResultBody } from './SearchDialog'

// The full page of a search over every space (`/search?q=…&scope=all`): the groups of the dialog, each result a link.
export function AllSpacesSearchView({ q, switcher }: { q: string; switcher: ReactNode }) {
  const all = useAllSpacesSearch(q, true)
  useDocumentTitle(t.search.title)
  const failed = all.query.isError
  return (
    <>
      <TopBar>
        <h1 className="truncate text-sm font-medium">{t.search.title}</h1>
      </TopBar>
      <TagColorsScope>
        <div
          className="mx-auto w-full max-w-3xl min-w-0 flex-1 px-2 py-4 max-md:pb-20 @xl/main:px-4"
          data-slot="all-spaces-search"
        >
          <div className="mb-2">{switcher}</div>
          {failed ? (
            <p className="px-2 py-10 text-center text-sm text-muted-foreground">
              {t.fmt.labelled(t.search.failed, all.query.error.message)}
            </p>
          ) : all.on && all.query.isPending ? (
            <p className="px-2 py-10 text-center text-sm text-muted-foreground">{t.search.loading}</p>
          ) : (
            <>
              {all.groups.map((g) => (
                <section key={g.space.id} aria-label={g.space.name} data-slot="search-group">
                  <GroupHeading group={g} />
                  <ul>
                    {g.items.map((p) => (
                      <li key={p.id}>
                        <Link
                          to={spaceUrls(g.space.id).page(p.id)}
                          className="mx-1.5 flex min-h-11 items-start gap-3 rounded-lg px-2.5 py-2 outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
                        >
                          <ResultBody page={p} query={q} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <MoreInSpace group={g} q={q.trim()} />
                </section>
              ))}
              {all.groups.length === 0 && (
                <p className="px-2 py-10 text-center text-sm text-muted-foreground">
                  <AllSpacesEmpty state={all} />
                </p>
              )}
              <AllSpacesFooter state={all} />
            </>
          )}
        </div>
      </TagColorsScope>
    </>
  )
}
