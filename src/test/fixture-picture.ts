import { deflateSync } from 'node:zlib'
import type { PictureData } from '@/app/types'
import type { PictureCodec } from '@/lib/images/load-picture'
import type { PictureType } from '@/lib/images/picture-data'

/**
 * Picture files built in memory for tests. The PNGs are real (1-bit
 * greyscale, all black); the JPEGs have a real header and frame segment but
 * no image data, which is all the editor reads from the bytes itself.
 */

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const be32 = (n: number): number[] => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]
const be16 = (n: number): number[] => [(n >>> 8) & 0xff, n & 0xff]
const ascii = (text: string): number[] => Array.from(text, ch => ch.charCodeAt(0))

function chunk(type: string, data: number[]): number[] {
  const body = [...ascii(type), ...data]
  return [...be32(data.length), ...body, ...be32(crc32(Uint8Array.from(body)))]
}

function padded(bytes: number[], size: number | undefined): Uint8Array {
  const out = new Uint8Array(Math.max(bytes.length, size ?? 0))
  out.set(bytes)
  return out
}

/** A PNG of the given pixel size; padded with zeros after its end to `size` bytes if given. */
export function pngBytes(width: number, height: number, size?: number): Uint8Array {
  const row = new Uint8Array(1 + Math.ceil(width / 8))
  const raw = new Uint8Array(row.length * height)
  return padded([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk('IHDR', [...be32(width), ...be32(height), 1, 0, 0, 0, 0]),
    ...chunk('IDAT', [...deflateSync(raw)]),
    ...chunk('IEND', []),
  ], size)
}

/**
 * The start of a JPEG of the given pixel size: SOI, a JFIF segment, a frame
 * header (`marker` 0xC0 baseline, 0xC2 progressive) and EOI.
 */
export function jpegBytes(width: number, height: number, size?: number, marker = 0xc0): Uint8Array {
  return padded([
    0xff, 0xd8,
    0xff, 0xe0, ...be16(16), ...ascii('JFIF'), 0, 1, 1, 0, ...be16(1), ...be16(1), 0, 0,
    0xff, marker, ...be16(11), 8, ...be16(height), ...be16(width), 1, 1, 0x11, 0,
    0xff, 0xd9,
  ], size)
}

export function pictureSrc(bytes: Uint8Array, type: PictureType): string {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return `data:${type};base64,${btoa(binary)}`
}

/** A picture as the editor stores it. */
export function fixturePicture(width: number, height: number, type: PictureType = 'image/png', name = 'photo.png'): PictureData {
  const bytes = type === 'image/png' ? pngBytes(width, height) : jpegBytes(width, height)
  return { src: pictureSrc(bytes, type), width, height, name }
}

export interface FixtureCodecOptions {
  /** Pixel size every "decoded" file has. */
  width: number
  height: number
  /** Whether the picture has no transparent pixel. Default true. */
  opaque?: boolean
  /** File size an encoding comes out at. Default: as small as the fixture bytes are. */
  sizeOf?: (width: number, height: number, type: PictureType) => number
}

/**
 * A stand-in for the browser's decoder and canvas (jsdom has neither): every
 * file "decodes" to the given size, and encodes to fixture bytes of the
 * requested size and type. `calls` records what was asked of it.
 */
export function fixtureCodec(options: FixtureCodecOptions): PictureCodec & { calls: string[] } {
  const calls: string[] = []
  return {
    calls,
    decode: async file => {
      if (file.type === 'text/plain') throw new Error('not an image')
      calls.push('decode')
      return {
        width: options.width,
        height: options.height,
        render: (width, height, source) => {
          if (source) calls.push(`crop ${source.x},${source.y} ${source.w}x${source.h} to ${width}x${height}`)
          return {
            opaque: () => options.opaque ?? true,
            encode: async type => {
              calls.push(`encode ${type} ${width}x${height}`)
              const size = options.sizeOf?.(width, height, type)
              const bytes = type === 'image/png' ? pngBytes(width, height, size) : jpegBytes(width, height, size)
              return new Blob([bytes.slice().buffer], { type })
            },
          }
        },
        close: () => { calls.push('close') },
      }
    },
  }
}
