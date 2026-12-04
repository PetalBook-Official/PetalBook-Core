import { describe, expect, it } from 'vitest'

// The app's sources by path from the web root (`/src/...`).
const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

const parent = (file: string) => file.slice(0, file.lastIndexOf('/'))
function normalize(path: string) {
  const out: string[] = []
  for (const part of path.split('/')) {
    if (part === '..') out.pop()
    else if (part !== '.') out.push(part)
  }
  return out.join('/')
}
function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith('@/')
    ? `/src/${spec.slice(2)}`
    : spec.startsWith('.')
      ? normalize(`${parent(from)}/${spec}`)
      : null
  if (!base) return null
  for (const ext of ['', '.ts', '.tsx', '/index.ts', '/index.tsx'])
    if (sources[base + ext] !== undefined) return base + ext
  return null
}

// Every module and package reached by static imports (not `import type`, not `import()`) from `entry`.
function staticReach(entry: string) {
  const files = new Set<string>()
  const packages = new Set<string>()
  const walk = (file: string) => {
    if (files.has(file)) return
    files.add(file)
    const text = sources[file]
    const re = /^\s*(?:import|export)\s+(?!type\b)(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm
    for (const m of text.matchAll(re)) {
      const spec = m[1]
      const target = resolveImport(file, spec)
      if (target) walk(target)
      else if (!spec.startsWith('.') && !spec.startsWith('@/')) packages.add(spec)
    }
  }
  walk(entry)
  return { files, packages }
}

describe('the page editor is loaded only when it is needed', () => {
  it('the app as first loaded, its listings included, does not import the editor', () => {
    const { files, packages } = staticReach('/src/App.tsx')
    expect(files.has('/src/pages/Lists.tsx')).toBe(true)
    expect(files.has('/src/components/peek/PeekPanel.tsx')).toBe(true)
    expect([...files].filter((f) => /components\/editor\/(EditorSession|EditorHost)\.tsx$/.test(f))).toEqual([])
    expect([...packages].filter((p) => p.startsWith('@tiptap/'))).toEqual([])
  })
})
