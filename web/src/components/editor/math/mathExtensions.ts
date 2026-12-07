import { mathExtensions } from './mathCommands'
import { MathBlockView, MathInlineView } from './MathViews'

// The two formula nodes of the Markdown layer, drawn with KaTeX and edited as source (createExtensions takes them
// as `mathInline` and `mathBlock`).
export const { mathInline: MathInlineWithView, mathBlock: MathBlockWithView } = mathExtensions({
  inline: MathInlineView,
  block: MathBlockView,
})
