import { isHeic, namedByContent, type Rule } from './attachmentTypes'
import { allows } from './fileTypes'
import { heicToJpeg, prepareImage, type ImageCodec, type Prepared } from './imageCompress'

/**
 * A picture as it goes up to be shown: a HEIC one as a JPEG (null when this browser cannot make it), an original as it
 * is, else made smaller, as WebP where the space takes it.
 */
export async function preparePicture(
  file: Blob & { name: string },
  codec: ImageCodec,
  { original, rule }: { original: boolean; rule?: Rule },
): Promise<Prepared | null> {
  if (isHeic(file)) return heicToJpeg(file, codec, !original)
  if (original) return { blob: file, name: namedByContent(file), compressed: false }
  return prepareImage(file, codec, allows(rule, 'webp'))
}
