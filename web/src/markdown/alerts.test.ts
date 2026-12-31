import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import {
  COMMANDS,
  matchCommands,
  runCommand,
  toggleQuote,
  isInAlert,
  labelOf,
} from '@/components/editor/slash/commands'
import { t } from '@/i18n'
import { extensions } from './index'
import { fromMarkdown, roundtrip, toMarkdown } from './testHarness'

const same = (md: string) => expect(roundtrip(md)).toBe(md)
const first = (md: string) => fromMarkdown(md).content![0]

describe('a callout of GitHub', () => {
  it('is a quote with a kind, whose first line is not text', () => {
    const quote = first('> [!NOTE]\n> Read this **first**.\n')
    expect(quote.type).toBe('blockquote')
    expect(quote.attrs!.alert).toBe('NOTE')
    expect(quote.content!.map((n) => n.content!.map((c) => c.text).join(''))).toEqual(['Read this first.'])
  })

  it.each([
    ['each kind', '> [!NOTE]\n> a\n\n> [!TIP]\n> a\n\n> [!IMPORTANT]\n> a\n\n> [!WARNING]\n> a\n\n> [!CAUTION]\n> a\n'],
    ['a word in small letters', '> [!note]\n> a\n'],
    [
      'text that starts with bold, a link, code, or a picture',
      '> [!TIP]\n> **a** b\n\n> [!TIP]\n> [a](https://x.org)\n\n> [!TIP]\n> `a`\n\n> [!TIP]\n> ![a](b.png)\n',
    ],
    ['further paragraphs', '> [!NOTE]\n> a\n>\n> b\n'],
    ['one in a list', '- a\n\n  > [!NOTE]\n  > b\n'],
    ['one in a quote', '> a\n>\n> > [!NOTE]\n> > b\n'],
    ['nothing but the line', '> [!NOTE]\n'],
    [
      'text that would be a list, a heading or a rule',
      '> [!NOTE]\n> \\- a\n\n> [!NOTE]\n> \\# a\n\n> [!NOTE]\n> \\---\n',
    ],
  ])('comes back as it was: %s', (_, md) => same(md))

  it.each([
    ['a list', '> [!NOTE]\n> - a\n> - b\n'],
    ['code', '> [!NOTE]\n> ```js\n> a\n> ```\n'],
    ['a table', '> [!NOTE]\n> | a |\n> | - |\n> | b |\n'],
    ['an empty line after the word', '> [!NOTE]\n>\n> a\n'],
  ])('keeps its kind and its blocks, and is steady, before %s', (_, md) => {
    const once = roundtrip(md)
    expect(roundtrip(once)).toBe(once)
    expect(fromMarkdown(once)).toEqual(fromMarkdown(md))
    expect(first(md).attrs!.alert).toBe('NOTE')
  })

  it.each([
    ['another word', '> [!INFO]\n> a\n'],
    ['words on the line', '> [!NOTE] a\n> b\n'],
    ['bold on the line', '> [!NOTE]**a**\n'],
    ['one that is text', '> \\[!NOTE]\n> a\n'],
    ['one further down', '> a\n> [!NOTE]\n'],
    ['one outside a quote', '[!NOTE]\na\n'],
  ])('is a plain quote, or text, for %s', (_, md) => {
    expect(first(md).attrs?.alert ?? null).toBeNull()
    expect(fromMarkdown(roundtrip(md))).toEqual(fromMarkdown(md))
  })

  it('is not made of text that was typed in a quote', () => {
    const typed = {
      type: 'doc',
      content: [{ type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: '[!NOTE]' }] }] }],
    }
    expect(first(toMarkdown(typed)).attrs!.alert).toBeNull()
  })
})

describe('making one', () => {
  let editor: Editor
  beforeEach(() => {
    editor = new Editor({ element: document.createElement('div'), extensions, content: '<p>a</p>' })
    editor.commands.setTextSelection(2)
  })
  afterEach(() => editor.destroy())
  const run = (id: string) => {
    const at = editor.state.selection.from
    return runCommand(
      editor,
      COMMANDS.find((c) => c.id === id)!,
      { from: at, to: at },
    )
  }
  const quote = () => editor.getJSON().content![0]

  it('makes a note of a line, turns it into another kind, a quote and text', () => {
    expect(run('alert')).toBe(true)
    expect(quote().attrs!.alert).toBe('NOTE')
    expect(run('warning')).toBe(true)
    expect(quote().attrs!.alert).toBe('WARNING')
    expect(quote().content).toHaveLength(1)
    expect(run('quote')).toBe(true)
    expect(quote()).toMatchObject({ type: 'blockquote', attrs: { alert: null } })
    expect(run('alert')).toBe(true)
    expect(quote().attrs!.alert).toBe('NOTE')
    // (What a line already is is not offered after the slash.)
    expect(run('alert')).toBe(false)
    toggleQuote(editor.chain()).run()
    expect(quote()).toMatchObject({ type: 'blockquote', attrs: { alert: null } })
    toggleQuote(editor.chain()).run()
    expect(quote().type).toBe('paragraph')
  })

  it('lists its kinds in one, or where they are searched for', () => {
    const kinds = () => matchCommands('', COMMANDS, isInAlert(editor)).filter((c) => c.group === 'kind')
    expect(kinds()).toHaveLength(0)
    expect(matchCommands(t.slash.items.warning).map(labelOf)).toContain(t.slash.items.warning)
    run('alert')
    expect(kinds()).toHaveLength(5)
  })

  it('names itself in the page, and keeps its kind when it is copied', () => {
    run('caution')
    const el = editor.view.dom.querySelector('blockquote')!
    expect(el.dataset.alert).toBe('caution')
    expect(el.dataset.alertName).toBe(t.alerts.caution)
    editor.commands.setContent(editor.getHTML())
    expect(quote().attrs!.alert).toBe('CAUTION')
  })
})
