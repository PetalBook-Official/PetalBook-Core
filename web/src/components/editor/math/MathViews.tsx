// The formulas of the page editor: drawn by KaTeX and edited as source, in place. A click (or Enter on a formula
// that is selected, which the arrow keys reach) opens the source; Escape, or leaving it, draws the formula again.
// The Markdown form does not depend on any of this (see markdown/math.ts).

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { NodeViewWrapper, useEditorState, type NodeViewProps } from '@tiptap/react'
import { Reveal } from '@/components/ui/motion'
import { t } from '@/i18n'
import { MathRender } from './MathRender'
import { MATH_EDIT_EVENT } from './mathCommands'

// The source being typed lives here, so the cursor of the field does not wait for the editor to hand the text
// back; a change from elsewhere (undo) replaces it.
function useDraft(value: string, onChange: (v: string) => void) {
  const [draft, setDraft] = useState(value)
  const sent = useRef(value)
  useEffect(() => {
    if (value !== sent.current) {
      sent.current = value
      setDraft(value)
    }
  }, [value])
  const change = (v: string) => {
    sent.current = v
    setDraft(v)
    onChange(v)
  }
  return [draft, change] as const
}

function useEditing(props: NodeViewProps, value: string) {
  const { editor, selected } = props
  const editable = useEditorState({ editor, selector: ({ editor: e }) => e.isEditable })
  const [editing, setEditing] = useState(false)
  const ref = useRef<HTMLElement | null>(null)
  const open = useCallback(() => editable && setEditing(true), [editable])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.addEventListener(MATH_EDIT_EVENT, open)
    return () => el.removeEventListener(MATH_EDIT_EVENT, open)
  }, [open])
  // An empty formula that is selected (one just made) opens at once for its source.
  const fresh = selected && value === ''
  const [wasFresh, setWasFresh] = useState(false)
  if (fresh !== wasFresh) {
    setWasFresh(fresh)
    if (fresh && editable) setEditing(true)
  }
  return { editable, editing: editable && editing, setEditing, open, ref }
}

// Back to the formula as a selected thing, where the arrow keys carry on from.
function settle(props: NodeViewProps, after: boolean) {
  const pos = typeof props.getPos === 'function' ? props.getPos() : undefined
  if (pos === undefined) return
  const chain = props.editor.chain().focus(null, { scrollIntoView: false })
  if (after) chain.setTextSelection(pos + props.node.nodeSize).run()
  else chain.setNodeSelection(pos).run()
}

export function MathBlockView(props: NodeViewProps) {
  const { node, updateAttributes, selected, HTMLAttributes } = props
  const value = node.attrs.value as string
  const { editing, setEditing, open, ref } = useEditing(props, value)
  const [draft, change] = useDraft(value, (v) => updateAttributes({ value: v }))
  const field = useRef<HTMLTextAreaElement>(null)
  // The page's attributes for a changed block in the history view (see history/diffExtension.ts).
  const marks = Object.fromEntries(Object.entries(HTMLAttributes).filter(([k]) => k.startsWith('data-')))
  useEffect(() => {
    if (editing) field.current?.focus()
  }, [editing])
  const finish = () => {
    setEditing(false)
    settle(props, false)
  }
  return (
    <NodeViewWrapper
      ref={ref}
      className="pb-math-block"
      data-editing={editing ? '' : undefined}
      data-selected={selected ? '' : undefined}
      {...marks}
    >
      <Reveal open={editing}>
        <textarea
          ref={field}
          className="pb-math-input"
          value={draft}
          rows={Math.min(14, Math.max(2, draft.split('\n').length))}
          aria-label={t.math.source}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || (e.key === 'Enter' && (e.metaKey || e.ctrlKey))) {
              e.preventDefault()
              finish()
            }
          }}
          onBlur={() => setEditing(false)}
        />
        <p className="pb-math-hint">{t.math.done}</p>
      </Reveal>
      <div
        contentEditable={false}
        className="pb-math-view"
        data-empty={value.trim() === '' ? '' : undefined}
        title={t.math.edit}
        onClick={open}
      >
        <MathRender value={editing ? draft : value} display block alert={editing} />
      </div>
    </NodeViewWrapper>
  )
}

export function MathInlineView(props: NodeViewProps) {
  const { node, updateAttributes, selected, deleteNode } = props
  const value = node.attrs.value as string
  const display = Boolean(node.attrs.display)
  const { editing, setEditing, open, ref } = useEditing(props, value)
  const [draft, change] = useDraft(value, (v) => updateAttributes({ value: v }))
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  useEffect(() => {
    if (editing) field.current?.focus()
  }, [editing])
  // A display formula is long more often than not, and a line that scrolls sideways hides most of it on a phone: its
  // field is a box of the page's width that wraps and grows with what is written (still one line of Markdown: the
  // line breaks the box makes are not in the formula).
  useLayoutEffect(() => {
    const el = field.current
    if (!display || !editing || !el) return
    el.style.height = 'auto'
    if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight}px`
  }, [display, editing, draft])
  // What is left in the field is the formula, without the spaces Markdown cannot keep at its edges; none left,
  // no formula.
  const close = (settled: boolean) => {
    setEditing(false)
    const trimmed = draft.trim()
    if (trimmed === '') {
      deleteNode()
      return
    }
    if (trimmed !== value) updateAttributes({ value: trimmed })
    if (settled) settle(props, true)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === 'Escape' || e.key === 'Enter') {
      e.preventDefault()
      close(true)
    }
  }
  return (
    <NodeViewWrapper
      as="span"
      ref={ref}
      className="pb-math-inline"
      data-display={display ? '' : undefined}
      data-editing={editing ? '' : undefined}
      data-selected={selected ? '' : undefined}
    >
      {editing ? (
        <span className="pb-math-inline-editor pb-fade" contentEditable={false}>
          {display ? (
            <textarea
              ref={field}
              className="pb-math-input pb-math-input-display"
              value={draft}
              rows={2}
              aria-label={t.math.inlineSource}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              onChange={(e) => change(e.target.value.replace(/[\r\n]+/g, ' '))}
              onKeyDown={onKeyDown}
              onBlur={() => close(false)}
            />
          ) : (
            <input
              ref={field}
              className="pb-math-input pb-math-input-inline"
              value={draft}
              size={Math.max(4, Math.min(48, draft.length + 1))}
              aria-label={t.math.inlineSource}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              onChange={(e) => change(e.target.value.replace(/[\r\n]+/g, ' '))}
              onKeyDown={onKeyDown}
              onBlur={() => close(false)}
            />
          )}
          <span className="pb-math-preview" role="presentation">
            <MathRender value={draft} display={display} alert />
          </span>
        </span>
      ) : (
        <span contentEditable={false} className="pb-math-view" title={t.math.edit} onClick={open}>
          <MathRender value={value} display={display} />
        </span>
      )}
    </NodeViewWrapper>
  )
}
