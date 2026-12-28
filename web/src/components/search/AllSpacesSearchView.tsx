import { type ReactNode, useRef } from 'react'
import { Link } from 'react-router'
import { FileText } from 'lucide-react'
import { TagColorsScope } from '@/components/TagChip'
import { Arrive, Rows } from '@/components/ui/motion'
import { PageHeading } from '@/components/layout/PageHeading'
import { BarTitle } from '@/components/layout/BarTitle'
import { PAGE_ICONS } from '@/lib/pageIcons'
import { TopBar } from '@/components/layout/TopBar'
import { useDocumentTitle } from '@/lib/useDocumentTitle'
import { spaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { AllSpacesEmpty, AllSpacesFooter, GroupHeading, MoreInSpace, useAllSpacesSearch } from './AllSpaces'
import { FoundText } from '@/components/files/EntryRows'
import { ROW, ROW_FOUND, ROW_ICON, ROW_LINK, ROW_LIST } from '@/lib/listRow'

// The full page of a search over every space (`/search?q=…&scope=all`): the groups of the dialog, each result a link.
export function AllSpacesSearchView({ q, switcher }: { q: string; switcher: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null)
  const all = useAllSpacesSearch(q, true)
  useDocumentTitle(t.search.title)
  const failed = all.query.isError
  return (
    <>
      <TopBar>
        <BarTitle icon={PAGE_ICONS.search} of={heading}>
          {t.search.title}
        </BarTitle>
      </TopBar>
      <TagColorsScope>
        <div className="mx-auto w-full max-w-3xl min-w-0 flex-1 px-2 py-4 @xl/main:px-4" data-slot="all-spaces-search">
          <PageHeading ref={heading} className="px-2">
            {t.search.title}
          </PageHeading>
          <div className="mb-2 px-2">{switcher}</div>
          {failed ? (
            <p className="px-2 py-10 text-center text-sm text-muted-foreground">
              {t.fmt.labeled(t.search.failed, all.query.error.message)}
            </p>
          ) : (
            <Arrive
              waiting={
                all.on &&
                all.query.isPending && (
                  <p className="px-2 py-10 text-center text-sm text-muted-foreground">{t.search.loading}</p>
                )
              }
            >
              <Rows as="div">
                {all.groups.map((g) => (
                  <section key={g.space.id} aria-label={g.space.name} data-slot="search-group">
                    <GroupHeading group={g} />
                    <Rows className={ROW_LIST}>
                      {g.items.map((p) => (
                        <li key={p.id} className={`${ROW} ${ROW_FOUND}`}>
                          <Link to={spaceUrls(g.space.id).page(p.id)} className={ROW_LINK}>
                            <span className={ROW_ICON}>
                              <FileText />
                            </span>
                            <FoundText page={p} query={q} />
                          </Link>
                        </li>
                      ))}
                    </Rows>
                    <MoreInSpace group={g} q={q.trim()} />
                  </section>
                ))}
              </Rows>
              {all.groups.length === 0 && (
                <p className="px-2 py-10 text-center text-sm text-muted-foreground">
                  <AllSpacesEmpty state={all} />
                </p>
              )}
              <AllSpacesFooter state={all} />
            </Arrive>
          )}
        </div>
      </TagColorsScope>
    </>
  )
}
