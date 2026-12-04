import { lazy } from 'react'

// The page editor is its own chunk, as on the page route: a listing that never opens a peek does not download it.
// `load` is an object's method so that a test can make it fail.
export const editorChunk = {
  load: () => import('@/components/editor/EditorHost').then((m) => ({ default: m.EditorHost })),
}

// React keeps a lazy component's failure for good: asking for the chunk again needs a new one.
let current = lazy(() => editorChunk.load())
export const lazyEditorHost = () => current
export function retryEditorChunk() {
  current = lazy(() => editorChunk.load())
}
