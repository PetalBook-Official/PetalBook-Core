// `virtual:find-texts/<language>`: the words the search of the settings has for the parts of pages, taken from the
// interface texts when the app is built, one language to a module (src/components/find/texts.source.ts).

import path from 'node:path'
import { runnerImport, type Plugin } from 'vite'

const NAME = 'virtual:find-texts/'

export function findTexts(root: string): Plugin {
  const src = path.join(root, 'src')
  return {
    name: 'find-texts',
    resolveId: (id) => (id.startsWith(NAME) ? `\0${id}` : null),
    async load(id) {
      if (!id.startsWith(`\0${NAME}`)) return null
      const { module, dependencies } = await runnerImport<{ texts: (content: string) => unknown }>(
        path.join(src, 'components/find/texts.source.ts'),
        { configFile: false, resolve: { alias: { '@': src } } },
      )
      for (const file of dependencies) this.addWatchFile(path.resolve(root, file))
      return `export default ${JSON.stringify(module.texts(id.slice(NAME.length + 1)))}`
    },
  }
}
