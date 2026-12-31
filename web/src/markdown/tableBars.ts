// A bar with a backslash before it never ends a cell of a table, and stands in the cell without that backslash: the
// rule of GitHub and of the published pages. The table extension takes two backslashes for a pair, so that a row with
// the formula `$\\|x\\|$` (the norm `\|x\|`) or the code `a\\|b` would fall into more cells than were written.

import type { Code, Construct, Effects, Extension, State, TokenizeContext } from 'micromark-util-types'
import { gfmTableToMarkdown } from 'mdast-util-gfm-table'

const BACKSLASH = 92
const BAR = 124
const LETTER = 97

// The text of a cell for what stands in it with the bars as they are, and back.
export const escapeBars = (text: string) => text.replace(/\|/g, '\\|')
export const unescapeBars = (text: string) => text.replace(/\\\|/g, '|')

// The table construct, which is shown a letter in place of each backslash and of a bar that follows one.
function wrapTable(table: Construct): Construct {
  return {
    ...table,
    tokenize(this: TokenizeContext, effects: Effects, ok: State, nok: State) {
      let real: Code = null
      let previous: Code = null
      let done = false
      const leave =
        (to: State): State =>
        () => {
          done = true
          return to(real)
        }
      const consume: Effects['consume'] = () => effects.consume(real)
      let inner = table.tokenize.call(this, { ...effects, consume }, leave(ok), leave(nok))
      const step: State = (code) => {
        real = code
        const hidden = code === BACKSLASH || (code === BAR && previous === BACKSLASH)
        previous = code
        const next = inner(hidden ? LETTER : code)
        if (done || !next) return next
        inner = next
        return step
      }
      return step
    },
  }
}

// Puts the wrapped construct in the place of the table construct of these extensions.
export function wrapTables(extensions: Extension[]): Extension[] {
  return extensions.map((extension) => {
    const flow = extension.flow?.null
    if (!flow) return extension
    const wrapped = [flow].flat().map((c) => (c.name === 'table' ? wrapTable(c) : c))
    return { ...extension, flow: { ...extension.flow, null: wrapped } }
  })
}

export const codeInCells = {
  exit: {
    codeText(this: any, token: any) {
      const value: string = this.resume()
      this.stack[this.stack.length - 1].value = this.data.inTable ? unescapeBars(value) : value
      this.exit(token)
    },
  },
}

const writeCode: any = gfmTableToMarkdown().handlers!.inlineCode!

export const codeInCellsToMarkdown = {
  handlers: {
    // The handler of the table extension writes a bar after a backslash as it is, so the code is given to it without bars.
    inlineCode: Object.assign(
      (node: any, parent: any, state: any, info: any) => {
        if (!state.stack.includes('tableCell')) return writeCode(node, parent, state, info)
        return escapeBars(writeCode(node, parent, { ...state, stack: [] }, info))
      },
      { peek: writeCode.peek },
    ),
  },
}
