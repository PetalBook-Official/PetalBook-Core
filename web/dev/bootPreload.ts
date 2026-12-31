// The page's first script (src/boot.ts) imports the app rather than containing it, and Vite writes into index.html only
// what that script itself is made of. This adds what the app is made of, its style sheets among it, so that the browser
// asks for all of it at once, as if the app were the first script.

import path from 'node:path'
import { type HtmlTagDescriptor, normalizePath, type Plugin, type Rollup } from 'vite'

// The modules of a build are named with forward slashes on Windows too.
const APP = normalizePath(path.resolve(import.meta.dirname, '../src/main.tsx'))

export function bootPreload(): Plugin {
  let base = '/'
  return {
    name: 'boot-preload',
    apply: 'build',
    configResolved: (config) => {
      base = config.base
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle }) {
        if (!bundle) return
        const chunks = Object.values(bundle).filter((f): f is Rollup.OutputChunk => f.type === 'chunk')
        const app = chunks.find((c) => c.facadeModuleId === APP || c.moduleIds.includes(APP))
        if (!app) throw new Error('the app has no chunk of its own')
        const files = new Set<string>()
        const styles = new Set<string>()
        const add = (chunk: Rollup.OutputChunk) => {
          if (files.has(chunk.fileName)) return
          files.add(chunk.fileName)
          chunk.imports.forEach((name) => add(bundle[name] as Rollup.OutputChunk))
          chunk.viteMetadata?.importedCss.forEach((name) => styles.add(name))
        }
        add(app)
        const missing = (names: Set<string>) =>
          [...names].filter((name) => !html.includes(`"${base}${name}"`)).map((name) => base + name)
        const tag = (attrs: HtmlTagDescriptor['attrs']): HtmlTagDescriptor => ({
          tag: 'link',
          attrs: { ...attrs, crossorigin: true },
          injectTo: 'head',
        })
        return [
          ...missing(files).map((href) => tag({ rel: 'modulepreload', href })),
          ...missing(styles).map((href) => tag({ rel: 'stylesheet', href })),
        ]
      },
    },
  }
}
