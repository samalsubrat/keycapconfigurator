import { describe, expect, it } from 'vitest'
import { fixturePicture, jpegBytes, pictureSrc, pngBytes } from '@/test/fixture-picture'
import {
  decodePictureSrc, MAX_PICTURE_BYTES, MAX_PICTURE_NAME, MAX_PICTURE_SIDE, pictureBytes, pictureHeader, pictureProblem,
} from './picture-data'

describe('pictureHeader', () => {
  it('reads the format and pixel size of a PNG and of a JPEG from their bytes', () => {
    expect(pictureHeader(pngBytes(320, 200))).toEqual({ type: 'image/png', width: 320, height: 200 })
    expect(pictureHeader(jpegBytes(1024, 768))).toEqual({ type: 'image/jpeg', width: 1024, height: 768 })
    // Progressive JPEGs use another frame marker.
    expect(pictureHeader(jpegBytes(640, 480, undefined, 0xc2))).toEqual({ type: 'image/jpeg', width: 640, height: 480 })
  })

  it('reads nothing from other data or cut-off files', () => {
    expect(pictureHeader(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))).toBeNull()
    expect(pictureHeader(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
    expect(pictureHeader(pngBytes(10, 10).slice(0, 20))).toBeNull()
    // A JPEG that ends before its frame header.
    expect(pictureHeader(jpegBytes(10, 10).slice(0, 20))).toBeNull()
    expect(pictureHeader(new Uint8Array(0))).toBeNull()
  })
})

describe('stored picture data', () => {
  it('decodes a PNG or JPEG data URL back to its bytes', () => {
    const bytes = pngBytes(3, 2)
    expect(decodePictureSrc(pictureSrc(bytes, 'image/png'))).toEqual({ type: 'image/png', bytes })
    expect(decodePictureSrc(pictureSrc(jpegBytes(3, 2), 'image/jpeg'))?.type).toBe('image/jpeg')
  })

  it('refuses anything that is not a base64 PNG or JPEG data URL', () => {
    const b64 = pictureSrc(pngBytes(1, 1), 'image/png').split(',')[1]
    for (const src of [
      '', 'https://example.com/a.png', `data:image/svg+xml;base64,${b64}`, `data:image/gif;base64,${b64}`,
      `data:image/png,${b64}`, `data:image/png;base64,${b64}"onload="x`, 'data:image/png;base64,@@@@',
      `data:image/png;base64,${b64.slice(0, -3)}`,
    ]) expect(decodePictureSrc(src), src.slice(0, 40)).toBeNull()
  })

  it('measures the data without decoding it', () => {
    for (const size of [70, 71, 72, 1000]) {
      expect(pictureBytes(pictureSrc(pngBytes(1, 1, size), 'image/png'))).toBe(size)
    }
    expect(pictureBytes('not a data url')).toBe(0)
  })
})

describe('pictureProblem', () => {
  it('accepts a picture whose data agrees with what it claims', () => {
    expect(pictureProblem(fixturePicture(400, 300))).toBeNull()
    expect(pictureProblem(fixturePicture(MAX_PICTURE_SIDE, 10, 'image/jpeg', 'wide.jpg'))).toBeNull()
  })

  it.each([
    ['a size other than the data has', { ...fixturePicture(400, 300), width: 800 }, 'size does not match'],
    ['PNG data declared as JPEG', { ...fixturePicture(4, 4), src: pictureSrc(pngBytes(4, 4), 'image/jpeg') }, 'declared type'],
    ['data that is no image', { ...fixturePicture(4, 4), src: `data:image/png;base64,${btoa('hello there, world')}` }, 'not a PNG or JPEG image'],
    ['a link instead of data', { ...fixturePicture(4, 4), src: 'https://example.com/a.png' }, 'not a PNG or JPEG data URL'],
    ['more pixels than a stored picture may have', fixturePicture(MAX_PICTURE_SIDE + 1, 10), `larger than ${MAX_PICTURE_SIDE} pixels`],
    ['no pixels', fixturePicture(0, 10), 'no pixels'],
    ['a name that is too long', { ...fixturePicture(4, 4), name: 'x'.repeat(MAX_PICTURE_NAME + 1) }, 'name is too long'],
    [
      'more data than a stored picture may have',
      { src: pictureSrc(pngBytes(4, 4, MAX_PICTURE_BYTES + 1), 'image/png'), width: 4, height: 4, name: 'big.png' },
      'larger than 750 kB',
    ],
  ])('refuses %s', (_case, picture, message) => {
    expect(pictureProblem(picture)).toContain(message)
  })

  it('accepts data of exactly the largest size', () => {
    const src = pictureSrc(pngBytes(4, 4, MAX_PICTURE_BYTES), 'image/png')
    expect(pictureProblem({ src, width: 4, height: 4, name: 'edge.png' })).toBeNull()
  })
})
