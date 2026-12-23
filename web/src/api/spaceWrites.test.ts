import { expect, it } from 'vitest'
// Node's own modules: the web app has no Node typings, and the test runs in Node.
// @ts-expect-error TS2591
import { readdirSync, readFileSync } from 'node:fs'

const count = (code: string, what: RegExp) => code.match(what)?.length ?? 0

// A write sent from what stays mounted through a change of space (the sidebar, its dialogs) keeps the callbacks of the
// space it was sent in only when the mutation's key holds the space: without one, the next render gives the request on
// its way the other space's cache.
it('every write in the space being shown has a key with that space', () => {
  const unkeyed = (readdirSync('src/api') as string[])
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
    .flatMap((f) => (readFileSync(`src/api/${f}`, 'utf8') as string).split(/\n(?=(?:export )?(?:function|const) )/))
    .filter((code) => /useSpace(Id|Api)\(\)/.test(code))
    .filter(
      (code) => count(code, /useMutation\(/g) > count(code, /mutationKey: (\['space', space\b|viewsWriteKey\(space)/g),
    )
    .map((code) => code.split('\n')[0])
  expect(unkeyed).toEqual([])
})
