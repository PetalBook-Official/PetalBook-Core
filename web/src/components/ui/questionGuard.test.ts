import { describe, expect, it } from 'vitest'

// `window.confirm`, `alert` and `prompt` show the address of the server on Android, are not drawn at all in the iPhone
// app (which answers "no" by itself), and look like neither. What asks uses components/ui/question.

const sources = import.meta.glob<string>('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })
const files = Object.entries(sources)
  .map(([f, s]) => [f.slice('/src/'.length), s] as const)
  .filter(([f]) => !/\.test\.tsx?$/.test(f) && !/^(testing|api\/fixtures)\//.test(f))

// With the reason.
const EXCEPT: Record<string, string> = {
  'components/editor/EditorSession.tsx': 'is being changed elsewhere, and takes components/layout/LeaveQuestion then',
}

const OF_WINDOW = /\b(?:window|globalThis|self)\s*(?:\?\.|\.)\s*(?:confirm|alert|prompt)\b/
const uses = (source: string) => {
  const code = source.replace(/^\s*(?:\/\/|\*|\/\*).*$/gm, '')
  if (OF_WINDOW.test(code)) return true
  // By its bare name, unless the file has one of its own.
  return ['confirm', 'alert', 'prompt'].some(
    (name) =>
      new RegExp(`(?<![\\w.$'"\`])${name}\\(`).test(code) &&
      !new RegExp(`\\b(?:const|let|function) ${name}\\b|[{,]\\s*${name}\\b[^(]*\\}`).test(code),
  )
}

describe('the browser is not asked to ask', () => {
  it('knows them', () => {
    for (const s of ['if (!window.confirm(x)) return', 'alert("x")', 'a = prompt(x)', 'globalThis.alert(x)'])
      expect(uses(s), s).toBe(true)
    for (const s of ['// window.confirm(x)', 'const confirm = () => {}\nconfirm()', 'manageApi.confirm(x)', 't.alert'])
      expect(uses(s), s).toBe(false)
  })
  it('nothing uses confirm, alert or prompt', () => {
    const found = files.filter(([, s]) => uses(s)).map(([f]) => f)
    expect(found).toEqual(Object.keys(EXCEPT))
  })
})
