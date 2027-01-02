import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import { BubbleMenu, type BubbleMenuProps } from '@tiptap/react/menus'
import { Bold, Code, ExternalLink, Italic, Link2, Link2Off, Strikethrough, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { touchDense } from '@/lib/touch'
import { cn } from 'cn'
import { normalizeUrl } from '@/lib/url'
import { pictureAddress } from '@/lib/pictureAddress'
import { t } from '@/i18n'
import { tps } from '@/i18n/pageSharing'
import { onButton } from '@/i18n/menuWords'
import { resolveAddressIn } from './pageFiles'
import { linkOpening } from '@/lib/fileAddress'
import { pressedFile } from '@/lib/openFile'
import { pageLinksOf } from './pageLinks'
import { Reveal, Swap } from '@/components/ui/motion'
import { popIn, popOut } from './pop'
import { removeLink } from '@/editor/removeLink'

const panel =
  'flex items-center gap-0.5 rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10'

// When each of them is shown. (The same function each time the page is drawn: another one is told to the editor in a
// transaction, which everything that listens to the editor then looks at, as a keyboard comes.)
type ShouldShow = NonNullable<BubbleMenuProps['shouldShow']>
// (With the focus in the text or in the panel: a page that is opened has its cursor at its start, where nobody put it, and
// that is in the link of a page that begins with one.)
const linkShown: ShouldShow = ({ editor: e, element, view, state }) =>
  e.isEditable &&
  state.selection.empty &&
  e.isActive('link') &&
  (view.hasFocus() || element.contains(document.activeElement))
const imageShown: ShouldShow = ({ editor: e, state }) =>
  e.isEditable && 'node' in state.selection && e.isActive('image')

// A panel comes and goes as a popover does. What takes it off the page is the editor, not React, in the middle of a change:
// a copy of it as it was goes out in its place.
function usePop(options: BubbleMenuProps['options']) {
  const menu = useRef<HTMLDivElement>(null)
  // (The same object each time: another one is told to the editor.)
  const [all] = useState<BubbleMenuProps['options']>(() => {
    let around: HTMLElement | null = null
    let clear = () => {}
    return {
      ...options,
      onShow: () => {
        clear()
        const el = menu.current
        around = el?.parentElement ?? null
        // Placed by the width it will have: squeezed beside the text, it would reach over the edge of a phone's window.
        if (el) el.style.width = 'max-content'
        if (el?.firstElementChild instanceof HTMLElement) popIn(el.firstElementChild)
      },
      onHide: () => {
        if (around?.isConnected && menu.current)
          clear = popOut(menu.current, around, { box: { visibility: 'visible', opacity: '1' } })
      },
    }
  })
  return { ref: menu, options: all }
}

function Tool({
  label,
  active,
  onClick,
  children,
}: {
  label: string
  active?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      title={label}
      aria-label={label}
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(touchDense, active ? 'bg-muted text-foreground' : 'text-muted-foreground')}
    >
      {children}
    </Button>
  )
}

// The URL box shared by both floating panels. Remounted (by key) whenever the
// link under the cursor changes so it always starts from that link's address.
export function UrlInput({
  editor,
  initial,
  onDone,
  autoFocus,
}: {
  editor: Editor
  initial: string
  onDone?: () => void
  autoFocus?: boolean
}) {
  const [value, setValue] = useState(initial)
  const apply = () => {
    const href = normalizeUrl(value)
    if (href) editor.chain().focus().extendMarkRange('link').setLink({ href }).run()
    onDone?.()
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      apply()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      editor.commands.focus()
      onDone?.()
    }
  }
  return (
    <>
      <input
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={t.link.urlPlaceholder}
        aria-label={t.link.edit}
        className="h-7 w-[min(14rem,calc(100vw-10rem))] rounded-md border border-input bg-background px-2 text-sm outline-none pointer-coarse:h-11 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
      />
      <Button type="button" size="sm" variant="ghost" onClick={apply}>
        {t.link.apply}
      </Button>
    </>
  )
}

// Whole-cell or node selections have their own handling; only a plain text
// range gets the formatting bubble.
const isTextRange = (sel: { empty: boolean }) => !sel.empty && !('node' in sel) && !('$anchorCell' in sel)

const selectionShown = (e: Editor) => e.isEditable && isTextRange(e.state.selection) && !e.isActive('codeBlock')
const SELECTION_BUBBLE = 'selectionBubble'

// Appears over selected text: bold, italic, strike, inline code, link. Not while the bar above a phone's keyboard is
// up (`bar`): the bar has all of them, and the system's own menu (cut, copy, paste) comes up in the same place.
export function SelectionBubble({ editor, bar }: { editor: Editor; bar: boolean }) {
  const [linkMode, setLinkMode] = useState(false)
  const pop = usePop({ placement: 'top', offset: 8, shift: { padding: 8 } })
  const shown = useCallback<ShouldShow>(({ editor: e }) => !bar && selectionShown(e), [bar])
  // The bar can come and go with the selection left as it is, which the menu does not look at by itself.
  const had = useRef(bar)
  useEffect(() => {
    if (had.current === bar || editor.isDestroyed) return
    had.current = bar
    const tell = (what: string) => editor.view.dispatch(editor.state.tr.setMeta(SELECTION_BUBBLE, what))
    if (bar) tell('hide')
    else if (editor.isFocused && selectionShown(editor)) {
      tell('show')
      tell('updatePosition')
    }
  }, [editor, bar])
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      strike: e.isActive('strike'),
      code: e.isActive('code'),
      link: e.isActive('link'),
      href: (e.getAttributes('link').href as string | undefined) ?? '',
    }),
  })

  // A new selection starts in the plain formatting row again.
  useEffect(() => {
    const reset = () => setLinkMode(false)
    editor.on('selectionUpdate', reset)
    return () => void editor.off('selectionUpdate', reset)
  }, [editor])

  return (
    <BubbleMenu editor={editor} pluginKey={SELECTION_BUBBLE} {...pop} shouldShow={shown}>
      <div className={cn(panel, 'origin-bottom')}>
        <Swap on={String(linkMode)} className="flex items-center gap-0.5">
          {linkMode ? (
            <UrlInput key={s.href} editor={editor} initial={s.href} autoFocus onDone={() => setLinkMode(false)} />
          ) : (
            <>
              <Tool label={t.toolbar.bold} active={s.bold} onClick={() => editor.chain().focus().toggleBold().run()}>
                <Bold />
              </Tool>
              <Tool
                label={t.toolbar.italic}
                active={s.italic}
                onClick={() => editor.chain().focus().toggleItalic().run()}
              >
                <Italic />
              </Tool>
              <Tool
                label={t.toolbar.strike}
                active={s.strike}
                onClick={() => editor.chain().focus().toggleStrike().run()}
              >
                <Strikethrough />
              </Tool>
              <Tool label={t.toolbar.code} active={s.code} onClick={() => editor.chain().focus().toggleCode().run()}>
                <Code />
              </Tool>
              <Tool label={onButton(t.toolbar.link)} active={s.link} onClick={() => setLinkMode(true)}>
                <Link2 />
              </Tool>
            </>
          )}
        </Swap>
      </div>
    </BubbleMenu>
  )
}

// Appears when the cursor rests inside a link: change the address, open it,
// or take the link off (the text stays).
export function LinkPopover({ editor }: { editor: Editor }) {
  // Kept off the window's edge on a phone, where the panel is nearly as wide as the screen.
  const pop = usePop({ placement: 'bottom-start', offset: 6, shift: { padding: 8 } })
  const { href, title } = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      href: (e.getAttributes('link').href as string | undefined) ?? '',
      title: (e.getAttributes('link').title as string | null | undefined) ?? null,
    }),
  })
  // A link to a page of the space opens that page in the app.
  const pageLinks = pageLinksOf(editor)
  const isPage = !!pageLinks && href !== '' && pageLinks.isPage(href)
  const url = resolveAddressIn(editor, href, title)
  // On a page shown without its space, a link into the space stands for something the page does not name.
  const hidden = href.startsWith('hidden:')
  return (
    <BubbleMenu editor={editor} pluginKey="linkPopover" {...pop} shouldShow={linkShown}>
      <div className={cn(panel, 'origin-top-left')}>
        {hidden ? (
          <span className="px-2 text-sm text-muted-foreground">{tps.editing.hiddenLink}</span>
        ) : (
          <UrlInput key={href} editor={editor} initial={href} />
        )}
        {hidden && url === '' ? null : isPage ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => pageLinks.openHref(href, title)}
            title={t.pageLinks.openInApp}
            aria-label={t.pageLinks.openInApp}
            className="text-muted-foreground"
          >
            <ExternalLink />
          </Button>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            // The address is kept as written in the page; a file of the space is opened through the files endpoint.
            render={
              <a href={url} {...linkOpening(url)} rel="noopener noreferrer" onClick={(e) => pressedFile(e, url)} />
            }
            title={t.link.open}
            aria-label={t.link.open}
            className="text-muted-foreground"
            nativeButton={false}
          >
            <ExternalLink />
          </Button>
        )}
        <Tool label={t.link.remove} onClick={() => removeLink(editor)}>
          <Link2Off />
        </Tool>
      </div>
    </BubbleMenu>
  )
}

const imageField =
  'h-7 w-[min(18rem,calc(100vw-9rem))] rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 aria-invalid:border-destructive'

// The two fields of the image popover. What is typed is kept as a draft until
// it is applied (Enter, or leaving the field); then the document's own value
// is shown again. The address is the one written in the page
// (`/assets/<id>/x.png`), not the URL the picture is loaded from, and it
// cannot be emptied: an image without an address is not an image.
export function ImageFields({ editor, alt, src }: { editor: Editor; alt: string; src: string }) {
  const [draftAlt, setDraftAlt] = useState<string | null>(null)
  const [draftSrc, setDraftSrc] = useState<string | null>(null)
  // Why the address typed last was not taken.
  const [why, setWhy] = useState<'empty' | 'refused' | null>(null)
  const refused = why !== null

  // Compared with the document at the moment of applying, not with what was drawn
  // last: leaving a field right after Enter must not apply twice.
  const applyAlt = () => {
    if (draftAlt === null) return
    const next = draftAlt.trim() || null
    if (next !== ((editor.getAttributes('image').alt as string | null) || null))
      editor.chain().updateAttributes('image', { alt: next }).run()
    setDraftAlt(null)
  }
  const applySrc = (): boolean => {
    if (draftSrc === null) return true
    const next = draftSrc.trim()
    setDraftSrc(null)
    // What the page has already is left as it is, whatever it is.
    if (next && next === editor.getAttributes('image').src) return true
    const read = pictureAddress(next)
    if (read.why) {
      setWhy(read.why)
      return false
    }
    setWhy(null)
    editor.chain().updateAttributes('image', { src: read.value }).run()
    return true
  }
  const keys = (apply: () => boolean | void, revert: () => void) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      if (apply() !== false) editor.commands.focus()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      revert()
      editor.commands.focus()
    }
  }

  return (
    <div className="flex flex-col gap-1.5 p-1">
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="w-10 shrink-0">{t.files.descriptionLabel}</span>
        <input
          value={draftAlt ?? alt}
          onChange={(e) => setDraftAlt(e.target.value)}
          onBlur={applyAlt}
          onKeyDown={keys(applyAlt, () => setDraftAlt(null))}
          placeholder={t.files.altPlaceholder}
          aria-label={t.files.altLabel}
          className={imageField}
        />
      </label>
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="w-10 shrink-0">{t.files.addressLabel}</span>
        <input
          value={draftSrc ?? src}
          onChange={(e) => {
            setWhy(null)
            setDraftSrc(e.target.value)
          }}
          onBlur={() => void applySrc()}
          onKeyDown={keys(applySrc, () => {
            setDraftSrc(null)
            setWhy(null)
          })}
          placeholder={t.files.addressPlaceholder}
          aria-label={t.files.addressLabel}
          aria-invalid={refused || undefined}
          spellCheck={false}
          className={`${imageField} font-mono text-xs`}
        />
      </label>
      <Reveal open={refused}>
        <p role="alert" className="pl-12 text-xs text-destructive">
          {why === 'refused' ? t.files.addressRefused : t.files.addressRequired}
        </p>
      </Reveal>
    </div>
  )
}

// Appears when an image is selected: its description (the alt text, which
// screen readers read and which shows when the file cannot be loaded), its
// address, or take the image out of the page.
export function ImagePopover({ editor }: { editor: Editor }) {
  // The panel is wider than most images; it starts at the image's left edge and is kept inside the window.
  const pop = usePop({ placement: 'bottom-start', offset: 6, shift: { padding: 8 } })
  const { alt, src, from } = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      alt: e.isActive('image') ? ((e.getAttributes('image').alt as string | null) ?? '') : '',
      src: e.isActive('image') ? ((e.getAttributes('image').src as string | null) ?? '') : '',
      from: e.state.selection.from,
    }),
  })
  return (
    <BubbleMenu editor={editor} pluginKey="imagePopover" {...pop} shouldShow={imageShown}>
      <div className={cn(panel, 'origin-top-left items-start')}>
        {/* Another image starts from its own values. */}
        <ImageFields key={from} editor={editor} alt={alt} src={src} />
        <Tool label={t.files.removeImage} onClick={() => editor.chain().focus().deleteSelection().run()}>
          <Trash2 />
        </Tool>
      </div>
    </BubbleMenu>
  )
}
