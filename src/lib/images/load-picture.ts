import type { PictureData } from '@/app/types'
import {
  MAX_PICTURE_BYTES, MAX_PICTURE_NAME, MAX_PICTURE_SIDE, pictureProblem, type PictureType,
} from './picture-data'

/**
 * Turning an uploaded file into a stored picture.
 *
 * Every upload is decoded by the browser and drawn again, never stored as it
 * came: that scales large photos down to print resolution, applies the
 * rotation a camera recorded, drops metadata such as GPS position, and
 * guarantees the stored data is a plain PNG or JPEG. JPEGs stay JPEG;
 * everything else becomes PNG (which keeps transparency), or JPEG when it has
 * no transparency and would be too large as PNG.
 */

/** File types offered in the file dialog. Anything the browser can decode is accepted. */
export const PICTURE_ACCEPT = 'image/png,image/jpeg,image/webp'
/** Uploads larger than this are refused unread. */
export const MAX_UPLOAD_BYTES = 40 * 1024 * 1024
/** A picture is not scaled below this (longest side) to fit the size limit. */
const MIN_PICTURE_SIDE = 256
const JPEG_QUALITY = 0.9

export interface RenderedPicture {
  /** True when no pixel is transparent. */
  opaque: () => boolean
  encode: (type: PictureType) => Promise<Blob>
}

export interface DecodedPicture {
  width: number
  height: number
  /** Draw the picture at this pixel size. */
  render: (width: number, height: number) => RenderedPicture
  close: () => void
}

export interface PictureCodec {
  /** Decode an image file. Rejects when the browser cannot read it. */
  decode: (file: Blob) => Promise<DecodedPicture>
}

async function decodeBitmap(file: Blob): Promise<ImageBitmap> {
  try {
    // Apply the rotation stored by cameras, so the stored picture needs none.
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch (err) {
    // Browsers from before that option existed reject it; they rotate by default or not at all.
    if (err instanceof TypeError) return createImageBitmap(file)
    throw err
  }
}

const browserCodec: PictureCodec = {
  async decode(file) {
    const bitmap = await decodeBitmap(file)
    return {
      width: bitmap.width,
      height: bitmap.height,
      render(width, height) {
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const context = canvas.getContext('2d')
        if (!context) throw new Error('this browser cannot draw pictures')
        context.imageSmoothingQuality = 'high'
        context.drawImage(bitmap, 0, 0, width, height)
        return {
          opaque: () => {
            const { data } = context.getImageData(0, 0, width, height)
            for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false
            return true
          },
          encode: type => new Promise<Blob>((resolve, reject) => {
            canvas.toBlob(
              blob => (blob ? resolve(blob) : reject(new Error('the picture could not be encoded'))),
              type,
              type === 'image/jpeg' ? JPEG_QUALITY : undefined,
            )
          }),
        }
      },
      close: () => bitmap.close(),
    }
  },
}

let codec: PictureCodec = browserCodec

/** Replace the decoder (tests have no canvas). Pass null for the browser's. */
export function setPictureCodec(next: PictureCodec | null): void {
  codec = next ?? browserCodec
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('the picture could not be read')))
    reader.onerror = () => reject(new Error('the picture could not be read'))
    reader.readAsDataURL(blob)
  })
}

export type PictureResult = { ok: true; picture: PictureData } | { ok: false; error: string }

/** Encode one size of the picture, preferring `first`; PNG falls back to JPEG when that loses nothing. */
async function encodeWithin(rendered: RenderedPicture, first: PictureType): Promise<Blob | null> {
  const blob = await rendered.encode(first)
  if (blob.size <= MAX_PICTURE_BYTES) return blob
  if (first === 'image/png' && rendered.opaque()) {
    const jpeg = await rendered.encode('image/jpeg')
    if (jpeg.size <= MAX_PICTURE_BYTES) return jpeg
  }
  return null
}

/**
 * Read an uploaded image file into a picture that can be stored with the
 * design: at most MAX_PICTURE_SIDE pixels on its longest side and
 * MAX_PICTURE_BYTES of data, stepping the size down until it fits.
 */
export async function loadPicture(file: File): Promise<PictureResult> {
  const fail = (reason: string): PictureResult => ({ ok: false, error: `“${file.name}” could not be added: ${reason}.` })
  if (file.size === 0) return fail('the file is empty')
  if (file.size > MAX_UPLOAD_BYTES) return fail(`it is larger than ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB`)

  let decoded: DecodedPicture
  try {
    decoded = await codec.decode(file)
  } catch {
    return fail('it is not a picture this browser can read (use PNG, JPEG or WebP)')
  }
  try {
    if (!(decoded.width >= 1) || !(decoded.height >= 1)) return fail('it has no pixels')
    const preferred: PictureType = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png'
    const longest = Math.max(decoded.width, decoded.height)
    for (let side = Math.min(longest, MAX_PICTURE_SIDE); ; side = Math.round(side * 0.8)) {
      const scale = side / longest
      const width = Math.max(1, Math.round(decoded.width * scale))
      const height = Math.max(1, Math.round(decoded.height * scale))
      const blob = await encodeWithin(decoded.render(width, height), preferred)
      if (blob) {
        const picture: PictureData = { src: await toDataUrl(blob), width, height, name: file.name.slice(0, MAX_PICTURE_NAME) }
        // The same check a saved design goes through on load: never store what could not be reopened.
        const problem = pictureProblem(picture)
        return problem ? fail(problem) : { ok: true, picture }
      }
      if (side <= MIN_PICTURE_SIDE) return fail('it is too detailed to store, even scaled down (try saving it as a JPEG)')
    }
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err))
  } finally {
    decoded.close()
  }
}
