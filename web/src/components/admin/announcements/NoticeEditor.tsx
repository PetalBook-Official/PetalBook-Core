// The body of an announcement, written as people will see it: formatted text, without Markdown signs. What is typed as
// Markdown (`**`, `- `, `# `) becomes the format at once.
import { useRef, useState } from 'react'
import { Heading } from '@tiptap/extension-heading'
import { Placeholder } from '@tiptap/extensions'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Bold, Italic, Link2, List } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Reveal } from '@/components/ui/motion'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { tan } from '@/i18n/announcements'
import { CjkBold, CjkCode, CjkItalic } from '@/markdown/inputRules'
import { removeLink } from '@/editor/removeLink'
import { linkOf, linkOk, noticeDoc, noticeMarkdown } from './noticeDoc'

// The two levels are drawn as in the finished text (NoticeText): h2 and h3 under the title.
const NoticeHeading = Heading.extend({
  parseHTML: () => [
    { tag: 'h1', attrs: { level: 1 } },
    { tag: 'h2', attrs: { level: 1 } },
    { tag: 'h3', attrs: { level: 2 } },
  ],
  renderHTML: ({ node, HTMLAttributes }) => [`h${(node.attrs.level as number) + 1}`, HTMLAttributes, 0],
}).configure({ levels: [1, 2] })

const extensions = [
  StarterKit.configure({
    bold: false,
    italic: false,
    code: false,
    strike: false,
    underline: false,
    heading: false,
    blockquote: false,
    codeBlock: false,
    horizontalRule: false,
    trailingNode: false,
    link: {
      openOnClick: false,
      defaultProtocol: 'https',
      isAllowedUri: (href) => linkOk(href),
      shouldAutoLink: (href) => /^https:\/\//i.test(href),
      HTMLAttributes: { target: null, rel: null, class: null },
    },
  }),
  NoticeHeading,
  CjkBold,
  CjkItalic,
  CjkCode,
  Placeholder.configure({ placeholder: () => tan.editor.bodyHint, emptyNodeClass: 'is-empty' }),
]

// As components/announcements/NoticeText draws the same elements.
const LOOK =
  'min-h-40 py-1 text-sm/6 break-words outline-none pointer-coarse:text-base/7 [&>*+*]:mt-3 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-semibold [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li+li]:mt-1 [&_a]:text-brand [&_a]:underline [&_a]:underline-offset-2 [&_a]:[overflow-wrap:anywhere] [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.9em] [&_p.is-empty:only-child]:before:pointer-events-none [&_p.is-empty:only-child]:before:float-left [&_p.is-empty:only-child]:before:h-0 [&_p.is-empty:only-child]:before:text-muted-foreground [&_p.is-empty:only-child]:before:content-[attr(data-placeholder)]'

// `body` is what it begins with; another text of its own needs another `key`.
export function NoticeEditor({
  body,
  lang,
  onChange,
}: {
  body: string
  lang: string
  onChange: (markdown: string) => void
}) {
  const [start] = useState(() => noticeDoc(body))
  const editor = useEditor({
    extensions,
    content: start,
    editorProps: {
      attributes: {
        class: LOOK,
        lang,
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': tan.editor.body,
        'data-slot': 'announcement-body',
      },
    },
    onUpdate: ({ editor: e }) => onChange(noticeMarkdown(e.getJSON())),
  })
  return (
    <div className="grid min-w-0 gap-2">
      <Tools editor={editor} />
      <EditorContent editor={editor} className="min-w-0" />
    </div>
  )
}

function Tools({ editor }: { editor: Editor }) {
  const on = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      link: e.isActive('link'),
      list: e.isActive('bulletList'),
      href: (e.getAttributes('link').href as string | undefined) ?? '',
    }),
  })
  const run = () => editor.chain().focus()
  return (
    <div role="toolbar" aria-label={tan.editor.toolbar} className="-ml-2 flex items-center gap-1 pointer-coarse:gap-2">
      <Tool label={tan.editor.bold} active={on.bold} onClick={() => run().toggleBold().run()}>
        <Bold aria-hidden="true" />
      </Tool>
      <Tool label={tan.editor.italic} active={on.italic} onClick={() => run().toggleItalic().run()}>
        <Italic aria-hidden="true" />
      </Tool>
      <LinkTool key={on.href} editor={editor} href={on.href} active={on.link} />
      <Tool label={tan.editor.list} active={on.list} onClick={() => run().toggleBulletList().run()}>
        <List aria-hidden="true" />
      </Tool>
    </div>
  )
}

const toolLook = (active: boolean) => cn('touch-hit', active ? 'bg-muted text-foreground' : 'text-muted-foreground')

function Tool({
  label,
  active,
  onClick,
  children,
}: {
  label: string
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      aria-pressed={active}
      // The text keeps the focus and what is selected in it.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={toolLook(active)}
    >
      {children}
    </Button>
  )
}

function LinkTool({ editor, href, active }: { editor: Editor; href: string; active: boolean }) {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState(href)
  const [wrong, setWrong] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const apply = () => {
    const to = linkOf(typed)
    if (!to) return setWrong(true)
    const chain = editor.chain().focus()
    if (editor.state.selection.empty && !active)
      chain.insertContent({ type: 'text', text: typed.trim(), marks: [{ type: 'link', attrs: { href: to } }] }).run()
    else chain.extendMarkRange('link').setLink({ href: to }).run()
    setOpen(false)
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={tan.editor.link}
            title={tan.editor.link}
            className={toolLook(active || open)}
          />
        }
      >
        <Link2 aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={10}
        className="w-80 max-w-[calc(100vw-2rem)] p-3"
        initialFocus={field}
        finalFocus={() => editor.view.dom}
      >
        <form
          data-slot="announcement-link"
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            e.stopPropagation()
            apply()
          }}
        >
          <Label className="grid gap-1.5">
            {tan.editor.linkAddress}
            <Input
              ref={field}
              value={typed}
              inputMode="url"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={wrong || undefined}
              placeholder="https://"
              onChange={(e) => {
                setTyped(e.target.value)
                setWrong(false)
              }}
            />
          </Label>
          <Reveal open={wrong}>
            <p role="alert" className="text-xs text-danger-text">
              {tan.editor.linkInvalid}
            </p>
          </Reveal>
          <div className="flex justify-end gap-3">
            {active && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  removeLink(editor)
                  setOpen(false)
                }}
              >
                {tan.editor.linkRemove}
              </Button>
            )}
            <Button type="submit">{tan.editor.linkDone}</Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  )
}
