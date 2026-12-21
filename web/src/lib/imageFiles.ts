// What counts as a picture, and how one is written in Markdown. Kept apart from the editor so that what only needs
// these (the quick note) does not pull the editor into the first load.

const DISPLAYABLE = /^image\/(png|jpe?g|gif|webp|avif|svg\+xml|bmp|x-icon|vnd\.microsoft\.icon)$/i
const DISPLAYABLE_EXT = /\.(png|jpe?g|gif|webp|avif|svg|bmp|ico)$/i

// Whether a file of the space is one a browser shows as a picture, by its name.
export const isImagePath = (path: string) => DISPLAYABLE_EXT.test(path)

export function isImageFile(file: { type: string; name: string }): boolean {
  return file.type ? DISPLAYABLE.test(file.type) : DISPLAYABLE_EXT.test(file.name)
}

// The clipboard carries files. Copying a picture in a browser or taking a
// screenshot is only that (or that with an `<img>` and no text): upload it.
// Copying from a spreadsheet or a document also puts a picture of the cells or
// pages on the clipboard next to rich text: then the text is what was meant.
export function clipboardMeansFiles(c: { html: string; text: string; fileCount: number }): boolean {
  if (c.fileCount === 0) return false
  if (c.html === '') return true
  return /<img\b/i.test(c.html) && c.text.trim() === ''
}

export const stemOf = (name: string) => name.replace(/\.[^./\\]+$/, '') || name

export const escapeLabel = (label: string) => label.replace(/[\\[\]]/g, '\\$&')

// How an uploaded file is written in a page's Markdown (the editor's source view and the quick note use the same).
export const imageMarkdown = (name: string, path: string) => `![${escapeLabel(stemOf(name))}](<${path}>)`
