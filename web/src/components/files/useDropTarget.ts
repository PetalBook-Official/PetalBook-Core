import { useId, useLayoutEffect, useRef, useState } from 'react'
import { useSpacePermissions } from '@/api/hooks'
import { TARGET_ATTR, targets } from './dnd'
import { planDrop, type FileItem, type FolderIndex } from '@/lib/folders'

// How long what is carried rests on a collapsed folder before it opens.
const OPEN_AFTER_MS = 700

// The look of a place that would take what is carried: the ground of what is chosen, and no line around it.
export const DROP_GROUND = 'bg-primary/15 hover:bg-primary/15'

// Makes an element a place to drop files and folders onto the folder `path`.
// It lights up only while what is being dragged could really go there, and
// does not accept anything else.
export function useDropTarget(
  path: string,
  index: FolderIndex | undefined,
  onDrop: (items: FileItem[], target: string) => void,
  onHover?: () => void,
) {
  return useDropTargetAs(useSpacePermissions().write, path, index, onDrop, onHover)
}

/** The same, with `write` given by the caller: a list that reads the permissions once for all its rows. */
export function useDropTargetAs(
  write: boolean,
  path: string,
  index: FolderIndex | undefined,
  onDrop: (items: FileItem[], target: string) => void,
  onHover?: () => void,
) {
  const [over, setOver] = useState(false)
  const id = useId()
  const live = useRef({ path, index, onDrop, onHover })
  useLayoutEffect(() => {
    live.current = { path, index, onDrop, onHover }
  })
  useLayoutEffect(() => {
    if (!write) return
    let timer: ReturnType<typeof setTimeout> | undefined
    targets.set(id, {
      accepts: (items) => planDrop(items, live.current.path, live.current.index).ok,
      enter: () => {
        setOver(true)
        timer = setTimeout(() => live.current.onHover?.(), OPEN_AFTER_MS)
      },
      leave: () => {
        setOver(false)
        clearTimeout(timer)
      },
      drop: (items) => live.current.onDrop(items, live.current.path),
    })
    return () => {
      clearTimeout(timer)
      targets.delete(id)
    }
  }, [id, write])
  return { over, props: write ? { [TARGET_ATTR]: id } : {} }
}
