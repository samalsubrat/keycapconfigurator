import type { PictureData } from '@/app/types'

/**
 * Pictures on keys are stored with the design as PNG or JPEG data URLs (the
 * two raster formats every SVG tool must read). This module checks stored
 * pictures without a browser: it reads the format and pixel size from the
 * bytes themselves, so a design file cannot claim a size or type its data
 * does not have.
 */

export type PictureType = 'image/png' | 'image/jpeg'

/** Longest side of a stored picture, in pixels. Larger uploads are scaled down. */
export const MAX_PICTURE_SIDE = 1600
/** Size of one stored picture's file data. Uploads are re-encoded to fit. */
export const MAX_PICTURE_BYTES = 750_000
/** All pictures of one design together. */
export const MAX_DESIGN_PICTURE_BYTES = 40_000_000
export const MAX_PICTURE_NAME = 200

/** How large a stored picture may be: pixels on its longest side, and bytes of file data. */
export interface PictureLimits {
  side: number
  bytes: number
}

/** A picture layer on a key. */
export const KEY_PICTURE_LIMITS: PictureLimits = { side: MAX_PICTURE_SIDE, bytes: MAX_PICTURE_BYTES }

const SRC = /^data:(image\/png|image\/jpeg);base64,([A-Za-z0-9+/]*={0,2})$/
/** Longest data URL a picture of `bytes` bytes can have. */
const maxSrcLength = (bytes: number): number => 'data:image/jpeg;base64,'.length + Math.ceil(bytes / 3) * 4

/**
 * The declared type and the bytes of a stored picture, or null if it is not a
 * base64 PNG/JPEG data URL (of at most `maxBytes` bytes).
 */
export function decodePictureSrc(src: string, maxBytes: number = MAX_PICTURE_BYTES): { type: PictureType; bytes: Uint8Array } | null {
  if (src.length > maxSrcLength(maxBytes)) return null
  const m = SRC.exec(src)
  if (!m) return null
  let binary: string
  try {
    binary = atob(m[2])
  } catch {
    return null
  }
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return { type: m[1] === 'image/png' ? 'image/png' : 'image/jpeg', bytes }
}

/** Size in bytes of the file data in a base64 data URL, without decoding it. */
export function pictureBytes(src: string): number {
  const comma = src.indexOf(',')
  if (comma === -1) return 0
  const length = src.length - comma - 1
  const padding = src.endsWith('==') ? 2 : src.endsWith('=') ? 1 : 0
  return Math.max(0, Math.floor((length * 3) / 4) - padding)
}

export interface PictureHeader {
  type: PictureType
  width: number
  height: number
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const be16 = (b: Uint8Array, i: number): number => (b[i] << 8) | b[i + 1]
const be32 = (b: Uint8Array, i: number): number => b[i] * 0x1000000 + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3])

function pngHeader(b: Uint8Array): PictureHeader | null {
  if (b.length < 24 || PNG_SIGNATURE.some((v, i) => b[i] !== v)) return null
  // The first chunk must be IHDR: length 13, then width and height.
  if (be32(b, 8) !== 13 || String.fromCharCode(b[12], b[13], b[14], b[15]) !== 'IHDR') return null
  return { type: 'image/png', width: be32(b, 16), height: be32(b, 20) }
}

function jpegHeader(b: Uint8Array): PictureHeader | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null
  let i = 2
  while (i + 3 < b.length) {
    if (b[i] !== 0xff) return null
    const marker = b[i + 1]
    // Fill bytes before a marker.
    if (marker === 0xff) { i++; continue }
    // Markers without a length: TEM and the restart markers.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue }
    // End of image, or start of scan, before any frame header.
    if (marker === 0xd9 || marker === 0xda) return null
    const length = be16(b, i + 2)
    if (length < 2) return null
    // Start-of-frame markers (all of C0–CF except DHT, JPG and DAC) carry the size.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (i + 9 > b.length) return null
      return { type: 'image/jpeg', width: be16(b, i + 7), height: be16(b, i + 5) }
    }
    i += 2 + length
  }
  return null
}

/** Format and pixel size, read from a PNG's IHDR chunk or a JPEG's frame header. */
export function pictureHeader(bytes: Uint8Array): PictureHeader | null {
  return pngHeader(bytes) ?? jpegHeader(bytes)
}

/** A byte count as people read it: "750 kB", "6 MB". */
export function formatBytes(bytes: number): string {
  return bytes >= 1_000_000 ? `${Math.round(bytes / 100_000) / 10} MB` : `${Math.round(bytes / 1000)} kB`
}

/**
 * Why a picture cannot be stored with a design, or null when it can: its
 * data must be a PNG or JPEG within the size limits whose own header agrees
 * with the declared type and pixel size.
 */
export function pictureProblem(picture: PictureData, limits: PictureLimits = KEY_PICTURE_LIMITS): string | null {
  if (picture.name.length > MAX_PICTURE_NAME) return 'its name is too long'
  if (picture.src.length > maxSrcLength(limits.bytes)) return `it is larger than ${formatBytes(limits.bytes)}`
  const decoded = decodePictureSrc(picture.src, limits.bytes)
  if (!decoded) return 'it is not a PNG or JPEG data URL'
  if (decoded.bytes.length > limits.bytes) return `it is larger than ${formatBytes(limits.bytes)}`
  const header = pictureHeader(decoded.bytes)
  if (!header) return 'its data is not a PNG or JPEG image'
  if (header.type !== decoded.type) return 'its data does not match its declared type'
  if (header.width < 1 || header.height < 1) return 'it has no pixels'
  if (header.width > limits.side || header.height > limits.side) return `it is larger than ${limits.side} pixels`
  if (picture.width !== header.width || picture.height !== header.height) return 'its size does not match its data'
  return null
}
