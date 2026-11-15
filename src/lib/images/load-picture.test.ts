import { afterEach, describe, expect, it } from 'vitest'
import { fixtureCodec, pngBytes } from '@/test/fixture-picture'
import { loadPicture, MAX_UPLOAD_BYTES, setPictureCodec } from './load-picture'
import { decodePictureSrc, MAX_PICTURE_BYTES, MAX_PICTURE_SIDE, pictureProblem } from './picture-data'

const file = (name: string, type: string, bytes: Uint8Array = pngBytes(1, 1)) => new File([bytes.slice().buffer], name, { type })

afterEach(() => setPictureCodec(null))

async function loaded(upload: File) {
  const result = await loadPicture(upload)
  if (!result.ok) throw new Error(result.error)
  return result.picture
}

describe('loadPicture', () => {
  it('stores a small picture at its own size, as a PNG that passes the stored-picture check', async () => {
    const codec = fixtureCodec({ width: 300, height: 200 })
    setPictureCodec(codec)
    const picture = await loaded(file('logo.png', 'image/png'))
    expect(picture).toMatchObject({ width: 300, height: 200, name: 'logo.png' })
    expect(decodePictureSrc(picture.src)?.type).toBe('image/png')
    expect(pictureProblem(picture)).toBeNull()
    expect(codec.calls).toEqual(['decode', 'encode image/png 300x200', 'close'])
  })

  it('scales a large photo down to the largest stored side, keeping its proportions and JPEG', async () => {
    setPictureCodec(fixtureCodec({ width: 4000, height: 3000 }))
    const picture = await loaded(file('holiday.jpg', 'image/jpeg'))
    expect(picture).toMatchObject({ width: MAX_PICTURE_SIDE, height: MAX_PICTURE_SIDE * 0.75 })
    expect(decodePictureSrc(picture.src)?.type).toBe('image/jpeg')
  })

  it('stores other formats as PNG', async () => {
    setPictureCodec(fixtureCodec({ width: 64, height: 64 }))
    const picture = await loaded(file('sticker.webp', 'image/webp'))
    expect(decodePictureSrc(picture.src)?.type).toBe('image/png')
  })

  it('stores an opaque picture as JPEG when it is too large as PNG', async () => {
    const codec = fixtureCodec({
      width: 1000, height: 1000,
      sizeOf: (_w, _h, type) => (type === 'image/png' ? MAX_PICTURE_BYTES + 1 : 100_000),
    })
    setPictureCodec(codec)
    const picture = await loaded(file('screenshot.png', 'image/png'))
    expect(decodePictureSrc(picture.src)?.type).toBe('image/jpeg')
    expect(picture).toMatchObject({ width: 1000, height: 1000 })
  })

  it('keeps a picture with transparency as PNG, stepping its size down until it fits', async () => {
    const codec = fixtureCodec({ width: 2000, height: 2000, opaque: false, sizeOf: (w, h) => (w * h) / 2 })
    setPictureCodec(codec)
    const picture = await loaded(file('cutout.png', 'image/png'))
    // 1600² and 1280² come out too large; 1024² (524 kB) fits.
    expect(picture).toMatchObject({ width: 1024, height: 1024 })
    expect(decodePictureSrc(picture.src)?.type).toBe('image/png')
    expect(codec.calls.filter(c => c.startsWith('encode'))).toEqual([
      'encode image/png 1600x1600', 'encode image/png 1280x1280', 'encode image/png 1024x1024',
    ])
  })

  it('gives up, with a reason, on a picture that never fits', async () => {
    const codec = fixtureCodec({ width: 800, height: 800, sizeOf: () => MAX_PICTURE_BYTES + 1 })
    setPictureCodec(codec)
    const result = await loadPicture(file('noise.png', 'image/png'))
    expect(result).toEqual({ ok: false, error: expect.stringContaining('“noise.png” could not be added: it is too detailed') })
    // The decoded picture is released on failure too.
    expect(codec.calls.at(-1)).toBe('close')
  })

  it('refuses files that are not pictures, empty files and oversized files', async () => {
    setPictureCodec(fixtureCodec({ width: 10, height: 10 }))
    const notes = await loadPicture(file('notes.txt', 'text/plain'))
    expect(notes.ok === false && notes.error).toContain('not a picture this browser can read')

    const empty = await loadPicture(new File([], 'empty.png', { type: 'image/png' }))
    expect(empty.ok === false && empty.error).toContain('the file is empty')

    const huge = file('huge.png', 'image/png')
    Object.defineProperty(huge, 'size', { value: MAX_UPLOAD_BYTES + 1 })
    const refused = await loadPicture(huge)
    expect(refused.ok === false && refused.error).toContain('larger than 40 MB')
  })

  it('reports, instead of throwing, where pictures cannot be decoded at all', async () => {
    // The real codec: jsdom has no createImageBitmap.
    const result = await loadPicture(file('logo.png', 'image/png'))
    expect(result.ok === false && result.error).toContain('could not be added')
  })
})
