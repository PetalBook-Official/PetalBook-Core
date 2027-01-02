// Images and attachments in the page editor: uploading them, showing them, and
// resolving the addresses they are written with.
//
// Uploads start from a paste of file data, a drop of files on the editor, or the
// toolbar. Each file shows a placeholder at the place it will go while it
// uploads. The placeholder is a decoration, not a node: nothing half-done is in
// the document, so autosave never writes one. When the upload is done the image
// (`![alt](path)`) or the link (`[original name](path)`) is inserted there, in
// the order the files were given; when it fails the placeholder goes away and
// the person is told. A picture put into a paragraph with text becomes a
// paragraph of its own, which splits the text where it goes: the editor shows a
// picture as a block, and in Markdown it is one only alone in its paragraph.
//
// However a file was chosen (either picker, a paste, a drop), a picture goes in as a picture and any other as a link.
// What counts as an image is what a browser can show (PNG, JPEG, GIF, WebP,
// AVIF, SVG, BMP, ICO). A TIFF photo is a file: a link, not a broken picture.
// A HEIC photo put in as a picture is made a JPEG (docs/api.md, "Which types
// may be attached").

import { Extension, type Editor } from '@tiptap/core'
import { Fragment, type Node as PMNode, type ResolvedPos } from '@tiptap/pm/model'
import { Plugin, PluginKey, type Transaction } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { ApiError } from '@/api/client'
import type { UploadedAsset } from '@/api/types'
import { addressToUrl, resolveAddress } from '@/lib/fileAddress'
import { openAddress } from '@/lib/openFile'
import { resolveHref } from '@/lib/pageLinks'
import { failureText } from '@/lib/failure'
import { formatBytes } from '@/lib/bytes'
import { browserCodec, type ImageCodec } from '@/lib/imageCompress'
import { preparePicture } from '@/lib/preparePicture'
import {
  heicIsConverted,
  isHeic,
  namedByContent,
  noneCanBeDropped,
  notAdded,
  sentName,
  type Rule,
} from '@/lib/attachmentTypes'
import { allowedByRefusal } from '@/lib/refusedTypes'
import { allows, extOf } from '@/lib/fileTypes'
import { typeWords } from '@/lib/typeWords'
import { t } from '@/i18n'
import { docToMarkdown, type DocJSON } from '@/markdown'
import { clipboardMeansFiles, escapeLabel, imageMarkdown, isImageFile, isImagePath, stemOf } from '@/lib/imageFiles'
import { patiently } from '@/lib/patiently'

// Refusals whose text names the file, or is about no single one: said as they are.
const SAID_WHOLE = new Set(['temporarily_unavailable', 'file_type_not_allowed', 'file_content_mismatch'])

export { clipboardMeansFiles, imageMarkdown, isImageFile, isImagePath, stemOf }

export interface PageFilesOptions {
  space: string
  // Uploads belong to a page. Without an id (a page that is not created yet) there is nowhere to put them.
  pageId: string | null
  // The folder of the page now; it changes when the page is moved.
  getFolder: () => string
  // Where an address of the text leads, for a page that is shown without its space (components/shared); '' for nowhere.
  // The default finds it from the folder.
  resolve?: (address: string, title?: string | null) => string
  // The server's limit in bytes, once known.
  getMaxUpload: () => number | undefined
  // The space's rule on types (docs/api.md, "Which types may be attached"), read for every file.
  getTypes?: () => Rule
  // The server refused a type that the rule here let through: it takes these.
  onTypesRefused?: (allowed: string[]) => void
  upload: (file: Blob, name: string) => Promise<UploadedAsset>
  // Where nobody may add a file: what is said instead.
  noFiles?: string
  // The "upload originals" preference, read for every file.
  getOriginal: () => boolean
  // `error` is what refused the upload, for a message that offers more than text (a link for a site administrator).
  notify: (message: string, error?: unknown) => void
  // Called right before an uploaded file is put into the document, so the
  // document can first be brought up to date with text typed elsewhere (the
  // source view): the file must land in that text, not replace it.
  beforeInsert?: () => void
  // Called right after, with the Markdown the file is written as.
  afterInsert?: (markdown: string) => void
  codec?: ImageCodec
}

interface Pending {
  id: number
  pos: number
  name: string
  seq: number
}

interface Store {
  options: PageFilesOptions
  resolveUrl: (address: string, title?: string | null) => string
  // Uploads of one editor run one after another.
  tail: Promise<void>
  counter: number
}

const key = new PluginKey<Pending[]>('pageFilesUploads')

const store = (editor: Editor) => (editor.storage as unknown as Record<string, Store>).pageFiles

// Where an address written in this page leads, for the browser.
// What the "open" button of a link goes to. An address with a scheme is opened
// only if it is one that opens a page or a program to write to someone; anything
// else (`javascript:`, `data:` ...) goes nowhere.
const OPENABLE = /^(https?|mailto|tel):/i
export function resolveAddressIn(editor: Editor, address: string, title?: string | null): string {
  const url =
    (editor.storage as unknown as Record<string, Store | undefined>).pageFiles?.resolveUrl(address, title) ?? address
  return /^[a-z][a-z0-9+.-]*:/i.test(url) && !OPENABLE.test(url) ? '#' : url
}

function placeholder(name: string): HTMLElement {
  const el = document.createElement('span')
  el.className = 'pb-upload-placeholder'
  el.contentEditable = 'false'
  el.setAttribute('role', 'status')
  el.textContent = t.files.uploading(name)
  return el
}

export function uploadFiles(
  editor: Editor,
  files: File[],
  opts: { pos?: number; replaceSelection?: boolean } = {},
): void {
  const st = store(editor)
  const o = st.options
  if (o.noFiles) return o.notify(o.noFiles)
  if (!o.pageId) {
    o.notify(t.files.noPage)
    return
  }
  // Refused here, before anything is sent: the type first, in one message for all, then the limit.
  const max = o.getMaxUpload()
  const rule = o.getTypes?.()
  const original = o.getOriginal()
  const accepted: File[] = []
  const refused: { name: string; sent: string }[] = []
  for (const f of files) {
    const sent = sentName(f, { original, rule })
    if (!allows(rule, extOf(sent))) refused.push({ name: f.name, sent })
    else if (max !== undefined && f.size > max)
      o.notify(t.files.tooLarge(f.name, formatBytes(f.size), formatBytes(max)))
    else accepted.push(f)
  }
  if (refused.length) o.notify(notAdded(refused, rule))
  if (!accepted.length || editor.isDestroyed) return

  const tr = editor.state.tr
  let at: number
  if (opts.pos !== undefined) at = opts.pos
  else if (opts.replaceSelection) {
    tr.deleteSelection()
    at = tr.selection.from
  } else at = editor.state.selection.to
  // Insert into the document as it will be after the selection is gone.
  at = Math.max(0, Math.min(at, tr.doc.content.size))
  const $at = tr.doc.resolve(at)
  if ($at.parent.type.spec.code) at = $at.after()

  const base = st.counter
  st.counter += accepted.length
  const items: Pending[] = accepted.map((f, i) => ({ id: base + i + 1, pos: at, name: f.name, seq: base + i + 1 }))
  editor.view.dispatch(tr.setMeta(key, { add: items }))

  st.tail = st.tail.then(() => runBatch(editor, accepted, items))
}

async function runBatch(editor: Editor, files: File[], items: Pending[]) {
  const o = store(editor).options
  let inserted = false
  for (let i = 0; i < files.length; i++) {
    if (editor.isDestroyed) return
    const file = files[i]
    const rule = o.getTypes?.()
    const original = o.getOriginal()
    // A HEIC picture kept as it is goes in as a link; every other one is made a JPEG.
    const asImage = isHeic(file) ? heicIsConverted(original, rule) : isImageFile(file)
    try {
      // Only a picture inserted as a picture is made smaller, or a JPEG.
      const prepared = asImage
        ? await preparePicture(file, o.codec ?? browserCodec, { original, rule })
        : { blob: file as Blob, name: namedByContent(file) }
      if (!prepared) {
        if (editor.isDestroyed) return
        editor.view.dispatch(editor.state.tr.setMeta(key, { remove: items[i].id }))
        o.notify(t.files.types.heic)
        continue
      }
      const asset = await patiently(() => {
        if (editor.isDestroyed) throw new DOMException('The page was closed.', 'AbortError')
        return o.upload(prepared.blob, prepared.name)
      })
      if (editor.isDestroyed) return
      insertUploaded(editor, items[i].id, asset, file.name, asImage, inserted)
      inserted = true
    } catch (e) {
      if (editor.isDestroyed) return
      editor.view.dispatch(editor.state.tr.setMeta(key, { remove: items[i].id }))
      const allowed = allowedByRefusal(e)
      if (allowed) o.onTypesRefused?.(allowed)
      o.notify(
        e instanceof ApiError && SAID_WHOLE.has(e.code) ? e.message : t.files.failed(file.name, failureText(e)),
        e,
      )
    }
  }
}

function insertUploaded(
  editor: Editor,
  id: number,
  asset: UploadedAsset,
  originalName: string,
  asImage: boolean,
  afterAnother: boolean,
) {
  ;(editor.storage as unknown as { pageFiles?: Store }).pageFiles?.options.beforeInsert?.()
  const { state } = editor
  const item = key.getState(state)?.find((p) => p.id === id)
  if (!item) return
  const { schema } = state
  const node = asImage
    ? schema.nodes.image.create({ src: asset.path, alt: stemOf(originalName) })
    : schema.text(originalName, [schema.marks.link.create({ href: asset.path })])
  const tr = state.tr
  const $pos = tr.doc.resolve(Math.min(item.pos, tr.doc.content.size))
  const meta: UploadsMeta = { remove: id }
  if (asImage && $pos.parent.inlineContent && ownParagraph($pos)) {
    // The files of the batch still on their way follow the picture.
    const after = putAlone(tr, $pos, node)
    const rest = (key.getState(state) ?? []).filter((p) => p.id !== id && p.pos === item.pos).map((p) => p.id)
    meta.move = { ids: rest, to: after }
  } else if (!$pos.parent.inlineContent) {
    tr.insert($pos.pos, schema.nodes.paragraph.create(null, node))
  } else {
    // Files of one batch go on separate lines, not run together.
    tr.insert($pos.pos, afterAnother ? Fragment.from([schema.nodes.hardBreak.create(), node]) : node)
  }
  editor.view.dispatch(tr.setMeta(key, meta))
  ;(editor.storage as unknown as { pageFiles?: Store }).pageFiles?.options.afterInsert?.(
    asImage ? imageMarkdown(originalName, asset.path) : linkMarkdown(originalName, asset.path),
  )
}

// A picture in a paragraph of its own: below the text before `$pos` and above the text after it. Answers where the
// picture's paragraph ends.
function putAlone(tr: Transaction, $pos: ResolvedPos, node: PMNode): number {
  let at: number
  if ($pos.parentOffset === $pos.parent.content.size) at = $pos.after()
  else if ($pos.parentOffset === 0) at = $pos.before()
  else {
    tr.split($pos.pos)
    at = $pos.pos + 1
  }
  tr.insert(at, $pos.parent.type.schema.nodes.paragraph.create(null, node))
  return at + 1 + node.nodeSize
}

// A picture that is somewhere already, by its address: put at the cursor (after a selection), where an uploaded one
// would go. It needs no upload, so it works where none is allowed.
export function insertPicture(editor: Editor, src: string, alt: string): void {
  if (editor.isDestroyed || !editor.isEditable) return
  const options = store(editor)?.options
  options?.beforeInsert?.()
  const { state } = editor
  const { schema } = state
  const node = schema.nodes.image.create({ src, alt: alt || null })
  const tr = state.tr
  let $pos = state.selection.$to
  if ($pos.parent.type.spec.code) $pos = tr.doc.resolve($pos.after())
  if (!$pos.parent.inlineContent) tr.insert($pos.pos, schema.nodes.paragraph.create(null, node))
  else if (ownParagraph($pos)) putAlone(tr, $pos, node)
  else tr.insert($pos.pos, node)
  editor.view.dispatch(tr.scrollIntoView())
  options?.afterInsert?.(
    docToMarkdown({ type: 'doc', content: [{ type: 'paragraph', content: [node.toJSON() as DocJSON] }] }).trim(),
  )
}

const linkMarkdown = (name: string, path: string) => `[${escapeLabel(name)}](<${path}>)`

// Whether a picture at this place gets a paragraph of its own: in a paragraph
// that has something else in it, unless that is a table cell, whose paragraphs
// are only the lines of one cell.
function ownParagraph($pos: ResolvedPos): boolean {
  return (
    $pos.parent.type.name === 'paragraph' &&
    $pos.parent.content.size > 0 &&
    !String($pos.node(-1).type.spec.tableRole ?? '').includes('cell')
  )
}

// Where a place in the document is after a change. A place inside a range the
// change replaced (the whole content put in anew: updated elsewhere, a version
// restored) has no place of its own to map to, and would land at the end of it;
// it goes where the same text is now, as far as the old and new documents agree
// at the start and at the end.
function mapPlace(tr: Transaction, pos: number): number {
  const mapped = tr.mapping.mapResult(pos, 1)
  if (!mapped.deleted) return mapped.pos
  const before = tr.before.content
  const after = tr.doc.content
  const start = before.findDiffStart(after)
  const end = before.findDiffEnd(after)
  // Nothing differs: the same content, put in anew.
  if (start === null || !end) return Math.min(pos, after.size)
  if (pos <= start) return Math.min(pos, after.size)
  if (pos >= end.a) return Math.max(0, pos + end.b - end.a)
  // Inside what changed: at the same distance from its start, not past its end.
  return Math.max(start, Math.min(start + (pos - start), end.b))
}

interface UploadsMeta {
  add?: Pending[]
  remove?: number
  // Placeholders that go elsewhere: after a picture that took a paragraph of its own.
  move?: { ids: number[]; to: number }
}

export const PageFiles = Extension.create<PageFilesOptions>({
  name: 'pageFiles',

  addOptions() {
    return {
      space: '',
      pageId: null,
      getFolder: () => '',
      getMaxUpload: () => undefined,
      upload: () => Promise.reject(new Error('no upload')),
      getOriginal: () => false,
      notify: () => undefined,
    }
  },

  addStorage() {
    const options = this.options
    return {
      options,
      resolveUrl: (address: string, title?: string | null) =>
        options.resolve?.(address, title) ?? addressToUrl(options.space, options.getFolder(), address),
      tail: Promise.resolve(),
      counter: 0,
    } satisfies Store
  },

  addProseMirrorPlugins() {
    const editor = this.editor
    const options = this.options
    // Said once for one drag over the text.
    let told = false
    return [
      new Plugin<Pending[]>({
        key,
        state: {
          init: () => [],
          apply(tr, items) {
            const meta = tr.getMeta(key) as UploadsMeta | undefined
            let next = tr.docChanged ? items.map((p) => ({ ...p, pos: mapPlace(tr, p.pos) })) : items
            if (meta?.add) next = [...next, ...meta.add]
            if (meta?.remove !== undefined) next = next.filter((p) => p.id !== meta.remove)
            const move = meta?.move
            if (move?.ids.length) next = next.map((p) => (move.ids.includes(p.id) ? { ...p, pos: move.to } : p))
            return next
          },
        },
        props: {
          decorations(state) {
            const items = key.getState(state) ?? []
            if (!items.length) return null
            return DecorationSet.create(
              state.doc,
              // `side` keeps several placeholders at one position in the order of their files.
              items.map((p) =>
                Decoration.widget(p.pos, () => placeholder(p.name), {
                  side: p.seq,
                  key: `upload-${p.id}`,
                  ignoreSelection: true,
                }),
              ),
            )
          },
          handlePaste(_view, event) {
            const data = event.clipboardData
            const files = data ? Array.from(data.files) : []
            if (
              !data ||
              !clipboardMeansFiles({
                html: data.getData('text/html'),
                text: data.getData('text/plain'),
                fileCount: files.length,
              })
            )
              return false
            event.preventDefault()
            uploadFiles(editor, files, { replaceSelection: true })
            return true
          },
          handleDrop(view, event, _slice, moved) {
            // Something of the page itself being dragged elsewhere is not an upload.
            if (moved) return false
            const files = event.dataTransfer ? Array.from(event.dataTransfer.files) : []
            if (!files.length) return false
            const at = view.posAtCoords({ left: event.clientX, top: event.clientY })
            event.preventDefault()
            uploadFiles(editor, files, { pos: at?.pos })
            return true
          },
          handleDOMEvents: {
            // Nothing of what is dragged may be attached: said while it is over the text, with what may be.
            dragenter: (_view, event) => {
              const rule = options.getTypes?.()
              if (!told && event.dataTransfer && noneCanBeDropped(event.dataTransfer.items, rule)) {
                told = true
                options.notify(t.files.types.cannotDrop(typeWords(rule!)))
              }
              return false
            },
            dragover: (_view, event) => {
              if (!event.dataTransfer || !noneCanBeDropped(event.dataTransfer.items, options.getTypes?.())) return false
              event.preventDefault()
              event.dataTransfer.dropEffect = 'none'
              return true
            },
            dragleave: (view, event) => {
              if (!view.dom.contains(event.relatedTarget as Node | null)) told = false
              return false
            },
            drop: () => {
              told = false
              return false
            },
            // A link to a file of the space has the address as it is written, which leads nowhere by itself. As with a
            // link to a page (pageLinks.ts), a click opens it where the text cannot be written, and Ctrl/⌘ where it can.
            // (A page shown without its space opens its links itself: SharedEditor.)
            click: (view, event) => {
              const a = (event.target as HTMLElement | null)?.closest?.('a[href]')
              if (options.resolve || !a || !view.dom.contains(a)) return false
              if (view.editable && !event.ctrlKey && !event.metaKey) return false
              const href = a.getAttribute('href')!
              const folder = options.getFolder()
              if (resolveAddress(href, folder).kind !== 'file' || resolveHref(folder, href)) return false
              event.preventDefault()
              openAddress(addressToUrl(options.space, folder, href))
              return true
            },
          },
        },
      }),
    ]
  },
})
