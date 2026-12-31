import type { ReactNode } from 'react'
import { useNavigationType } from 'react-router'
import type { Page } from '@/api/types'
import { markdownToDoc, type DocJSON } from '@/markdown'
import { draftRefFor, loadDraft } from '@/editor/draftStore'
import { fieldsOf, othersOf } from '@/editor/saveController'
import { StaticDoc } from '@/components/reading/StaticBody'
import { Reveal, useStays } from '@/components/ui/motion'
import type { KnownHead } from '@/components/skeletons'
import { useTypes } from '@/api/hooks'
import { t } from '@/i18n'
import { PropertyPanel } from './propertyPanelPart'
import { SourcesEditor } from './SourceEditor'
import { SystemFields } from './SystemFields'
import { TagsEditor } from './TagsEditor'

// A page that has been read while it slides in (ui/slide), or was read a moment ago. Its editor is made once the page stands: making it would hold
// up the motion. Until then its first lines are drawn as they will be, where they will be, and stay as the editor takes
// their place (`data-stands`, ui/arrive).

// Enough to fill a phone, and little enough to be read at once.
const CHARS = 1800
// What looks the same drawn as in the editor, at every moment. A picture, a table or a formula comes with the editor.
const PLAIN =
  /^(?:paragraph|heading|bulletList|orderedList|listItem|taskList|taskItem|blockquote|horizontalRule|hardBreak|text)$/
const plain = (node: DocJSON): boolean => PLAIN.test(node.type ?? '') && (node.content ?? []).every(plain)
// A line that gives an address or a note to another one: the beginning of the text cannot be read without its end.
const DEFINES = /^ {0,3}\[[^\]\n]+\]:/m
const FENCE = /^ {0,3}(?:```|~~~|\$\$)/m

/** The first blocks of a text, up to one that is more than words; null where they cannot be told by themselves. */
export function firstBlocks(markdown: string): DocJSON[] | null {
  if (DEFINES.test(markdown)) return null
  let text = markdown
  const cut = markdown.length > CHARS ? markdown.indexOf('\n\n', CHARS) : -1
  if (cut >= 0) text = markdown.slice(0, cut)
  const fence = text.search(FENCE)
  if (fence >= 0) text = text.slice(0, fence)
  if (text.length > 4 * CHARS) return null
  try {
    const blocks = markdownToDoc(text).content ?? []
    const end = blocks.findIndex((b) => !plain(b))
    return end < 0 ? blocks : blocks.slice(0, end)
  } catch {
    return null
  }
}

const blank = (blocks: DocJSON[]) =>
  blocks.length === 0 || (blocks.length === 1 && blocks[0]!.type === 'paragraph' && !blocks[0]!.content?.length)

/** What the fields and the text of a page are told by, from the still page to the editor: of another reading of the
 *  page they are others, and fade in. */
export const fieldsKey = (page: Pick<Page, 'id' | 'rev'>) => `fields|${page.id}|${page.rev}`
export const subtitleKey = (page: Page) => `subtitle|${page.id}|${page.rev}`
export const textKey = (page: Page) => `text|${page.id}|${page.rev}`

function Stays({ on, className, children }: { on: string; className?: string; children: ReactNode }) {
  return (
    <div inert className={className} {...useStays(on)}>
      {children}
    </div>
  )
}

const nothing = () => {}

/** The fields under the title as they are read, before there is an editor. `rev`: of the page as it was read. */
export function StillFields({ page, rev = page.rev, write }: { page: Page; rev?: string; write: boolean }) {
  const fields = fieldsOf(page.meta)
  const { created } = page.meta
  const typeName = page.effectiveType ?? ''
  return (
    <Stays on={fieldsKey({ id: page.id, rev })} className="mt-4 mb-6 flex flex-col gap-2">
      <TagsEditor tags={fields.tags} onChange={nothing} suggestions={[]} readOnly={!write} />
      <SourcesEditor sources={fields.source} onChange={nothing} used={[]} presets={[]} readOnly={!write} />
      <SystemFields id={page.id} created={typeof created === 'string' ? created : undefined} />
      <Reveal open={typeName !== ''}>
        {typeName !== '' && (
          <PropertyPanel typeName={typeName} values={othersOf(page.meta)} onChange={nothing} readOnly={!write} />
        )}
      </Reveal>
    </Stays>
  )
}

/** The head of a page with its first lines, or as it was given where the page may come to look otherwise. */
export function useStillPage({
  page,
  head,
  space,
  userId,
  write,
  onPress,
}: {
  page: Page | null
  head?: KnownHead
  space: string
  userId: string
  write: boolean
  // A tap into the text, by one who may write.
  onPress: (text: Element, at: { clientX: number; clientY: number }) => void
}): KnownHead | undefined {
  // Come back to, it stands where it was left, which may be further down.
  const back = useNavigationType() === 'POP'
  // The properties of a type stand over the text: it is drawn once their height is known, so that nothing moves it.
  const typeName = page?.effectiveType ?? ''
  const types = useTypes(typeName !== '')
  const panel = PropertyPanel.useReady(typeName !== '')
  if (!page || !head || back || window.location.hash) return head
  if (typeName !== '' && !(panel && types.isSuccess)) return head
  // A draft may say anything.
  if (page.draft || loadDraft(draftRefFor(userId, space, page.id))) return head
  const fields = fieldsOf(page.meta)
  const blocks = firstBlocks(page.body)
  if (!blocks) return head
  return {
    ...head,
    subtitle:
      write || fields.subtitle ? (
        <Stays
          on={subtitleKey(page)}
          className="pb-subtitle mt-1 break-words whitespace-pre-wrap pointer-coarse:min-h-9"
        >
          {fields.subtitle || <span className="opacity-50 print:hidden">{t.editor.subtitlePlaceholder}</span>}
        </Stays>
      ) : null,
    fields: <StillFields page={page} write={write} />,
    text: (
      // (What is inert takes no press: it is the box around it that is pressed.)
      <div data-pressable={write || undefined} onClick={write ? (e) => onPress(e.currentTarget, e) : undefined}>
        <Stays on={textKey(page)}>
          {write && blank(blocks) ? (
            // What an empty page is for, as the editor says it.
            <div className="pb-prose">
              <p>
                <span className="pointer-events-none float-left h-0 text-muted-foreground opacity-65 print:hidden">
                  {t.editor.bodyPlaceholder}
                </span>
                <br />
              </p>
            </div>
          ) : (
            <StaticDoc blocks={blocks} space={space} folder={page.folder} />
          )}
        </Stays>
      </div>
    ),
  }
}
