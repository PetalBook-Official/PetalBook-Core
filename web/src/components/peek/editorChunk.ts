import { chunk } from '@/lib/chunk'

// The page editor is its own chunk, as on the page route: a listing that never opens a peek does not download it.
// `load` is an object's method so that a test can make it fail.
export const editorChunk = {
  load: () => import('@/components/editor/EditorHost').then((m) => ({ default: m.EditorHost })),
}

// A new one asks for the chunk again, and forgets what the one before had read.
const read = () => chunk(() => editorChunk.load())
let current = read()
export const lazyEditorHost = () => current
export function retryEditorChunk() {
  current = read()
}
