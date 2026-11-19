import { afterEach, describe, expect, it } from 'vitest'
import { setPictureCodec } from '@/lib/images/load-picture'
import { decodePictureSrc, pictureHeader } from '@/lib/images/picture-data'
import { createEditorStore } from '@/store/editor-store'
import { fixtureCodec, fixturePicture, pngBytes } from '@/test/fixture-picture'
import { loadDesignModel } from '@/test/fixtures'
import {
  BOARD_PICTURE_LAYER_ID, BOARD_PICTURE_LIMITS, boardBounds, boardPictureSlices, boardSlice, newBoardPicture,
  placeBoardPicture, placeOnBoard, removeBoardPicture, setBoardPictureBox, setBoardPictureFile, setBoardPictureOpacity,
} from './board-picture'

const artwork = loadDesignModel()
const pngFile = (name: string) => new File([pngBytes(2, 2).slice().buffer], name, { type: 'image/png' })

afterEach(() => setPictureCodec(null))

describe('placing the board picture', () => {
  it('measures the board as the area the keys cover', () => {
    const b = boardBounds(artwork)
    for (const { box } of artwork.keys) {
      expect(box.x).toBeGreaterThanOrEqual(b.x)
      expect(box.y).toBeGreaterThanOrEqual(b.y)
      expect(box.x + box.w).toBeLessThanOrEqual(b.x + b.w + 1e-9)
      expect(box.y + box.h).toBeLessThanOrEqual(b.y + b.h + 1e-9)
    }
    expect(artwork.keys.some(k => k.box.x === b.x)).toBe(true)
    expect(artwork.keys.some(k => k.box.y === b.y)).toBe(true)
  })

  it('fits the whole picture inside the board, or covers the board, centred and in proportion', () => {
    const bounds = { x: 10, y: 20, w: 400, h: 100 }
    expect(placeOnBoard({ width: 200, height: 100 }, bounds, 'fit')).toEqual({ x: 110, y: 20, w: 200, h: 100 })
    expect(placeOnBoard({ width: 200, height: 100 }, bounds, 'fill')).toEqual({ x: 10, y: -30, w: 400, h: 200 })
  })

  it('starts a new board picture covering the board, fully opaque', () => {
    const picture = newBoardPicture(fixturePicture(300, 100), boardBounds(artwork))
    expect(picture).toMatchObject({ width: 300, height: 100, name: 'photo.png', opacity: 100 })
    expect(picture.box).toEqual(placeOnBoard(picture, boardBounds(artwork), 'fill'))
  })
})

describe('boardSlice', () => {
  // 1000 × 500 pixels over 500 × 250 units: 2 pixels per unit.
  const picture = { ...fixturePicture(1000, 500), box: { x: 0, y: 0, w: 500, h: 250 }, opacity: 100 }

  it('takes the whole pixels an area touches, and says where they lie', () => {
    expect(boardSlice(picture, { x: 10.2, y: 5, w: 20, h: 10 })).toEqual({
      pixels: { x: 20, y: 10, w: 41, h: 20 },
      box: { x: 10, y: 5, w: 20.5, h: 10 },
    })
  })

  it('keeps to the picture where the area runs past it', () => {
    expect(boardSlice(picture, { x: -10, y: -10, w: 20, h: 20 })).toEqual({
      pixels: { x: 0, y: 0, w: 20, h: 20 },
      box: { x: 0, y: 0, w: 10, h: 10 },
    })
  })

  it('has nothing for an area the picture does not reach, or only touches', () => {
    expect(boardSlice(picture, { x: 600, y: 0, w: 50, h: 50 })).toBeNull()
    expect(boardSlice(picture, { x: 500, y: 0, w: 10, h: 10 })).toBeNull()
    expect(boardSlice(picture, { x: 0, y: -20, w: 10, h: 20 })).toBeNull()
  })
})

describe('board picture commands', () => {
  it('reads a large upload, scaled down to the board limit, as one undo step covering the board', async () => {
    const store = createEditorStore()
    setPictureCodec(fixtureCodec({ width: 8000, height: 2000 }))
    expect(await setBoardPictureFile(store, artwork, pngFile('wrap.png'))).toBe(true)
    const picture = store.getState().boardPicture
    expect(picture).toMatchObject({ width: BOARD_PICTURE_LIMITS.side, height: BOARD_PICTURE_LIMITS.side / 4, name: 'wrap.png', opacity: 100 })
    expect(picture?.box).toEqual(placeOnBoard({ width: 4, height: 1 }, boardBounds(artwork), 'fill'))
    expect(store.getState().history.past).toHaveLength(1)
    store.getState().undo()
    expect(store.getState().boardPicture).toBeNull()
    store.getState().redo()
    expect(store.getState().boardPicture).toEqual(picture)
  })

  it('replaces the picture, keeping its opacity, and shows its layer again', async () => {
    const store = createEditorStore()
    setPictureCodec(fixtureCodec({ width: 400, height: 100 }))
    await setBoardPictureFile(store, artwork, pngFile('first.png'))
    setBoardPictureOpacity(store, 40)
    store.getState().setHiddenIds([BOARD_PICTURE_LAYER_ID])
    setPictureCodec(fixtureCodec({ width: 100, height: 100 }))
    await setBoardPictureFile(store, artwork, pngFile('second.png'))
    expect(store.getState().boardPicture).toMatchObject({ name: 'second.png', width: 100, height: 100, opacity: 40 })
    expect(store.getState().hiddenIds).not.toContain(BOARD_PICTURE_LAYER_ID)
  })

  it('reports a file it cannot read, and changes nothing', async () => {
    const store = createEditorStore()
    setPictureCodec(fixtureCodec({ width: 10, height: 10 }))
    expect(await setBoardPictureFile(store, artwork, new File(['hello'], 'notes.txt', { type: 'text/plain' }))).toBe(false)
    expect(store.getState().boardPicture).toBeNull()
    expect(store.getState().notice).toMatchObject({ kind: 'error', text: expect.stringContaining('“notes.txt” could not be added') })
    expect(store.getState().history.past).toHaveLength(0)
  })

  it('places, moves, resizes, fades and removes it, each as an undo step', () => {
    let time = 0
    const store = createEditorStore({ now: () => time })
    store.getState().applyPatch(draft => { draft.boardPicture = newBoardPicture(fixturePicture(200, 100), boardBounds(artwork)) })

    placeBoardPicture(store, artwork, 'fit')
    expect(store.getState().boardPicture?.box).toEqual(placeOnBoard({ width: 200, height: 100 }, boardBounds(artwork), 'fit'))

    time = 10_000
    setBoardPictureBox(store, { x: 1.23456, y: 2, w: 300, h: 150 })
    time += 100
    setBoardPictureBox(store, { x: 5, y: 6, w: 300, h: 150 })
    expect(store.getState().boardPicture?.box).toEqual({ x: 5, y: 6, w: 300, h: 150 })
    // Two quick moves are one step.
    expect(store.getState().history.past).toHaveLength(3)

    // A size that is not positive, or not a number, is ignored.
    setBoardPictureBox(store, { x: 5, y: 6, w: 0, h: 150 })
    setBoardPictureBox(store, { x: Number.NaN, y: 6, w: 10, h: 150 })
    expect(store.getState().boardPicture?.box).toEqual({ x: 5, y: 6, w: 300, h: 150 })

    time += 10_000
    setBoardPictureOpacity(store, 140)
    expect(store.getState().boardPicture?.opacity).toBe(100)
    setBoardPictureOpacity(store, -3)
    expect(store.getState().boardPicture?.opacity).toBe(0)

    expect(removeBoardPicture(store)).toBe(true)
    expect(store.getState().boardPicture).toBeNull()
    expect(removeBoardPicture(store)).toBe(false)
    store.getState().undo()
    expect(store.getState().boardPicture).toMatchObject({ opacity: 0, box: { x: 5, y: 6, w: 300, h: 150 } })
  })
})

describe('boardPictureSlices', () => {
  it('cuts one piece per key, at the picture own resolution, as PNG, covering the key', async () => {
    const codec = fixtureCodec({ width: 1000, height: 400 })
    setPictureCodec(codec)
    const picture = newBoardPicture(fixturePicture(1000, 400), boardBounds(artwork))
    const slices = await boardPictureSlices(picture, artwork.keys)
    expect(slices.size).toBe(artwork.keys.length)
    for (const key of artwork.keys) {
      const slice = slices.get(key.id)
      if (!slice) throw new Error(`${key.id} has no piece`)
      const cut = boardSlice(picture, key.box)
      const stored = decodePictureSrc(slice.src, BOARD_PICTURE_LIMITS.bytes)
      expect(stored?.type).toBe('image/png')
      expect(pictureHeader(stored?.bytes ?? new Uint8Array())).toMatchObject({ width: cut?.pixels.w, height: cut?.pixels.h })
      expect(slice.box).toEqual(cut?.box)
      expect(slice.opacity).toBe(100)
      // The piece covers the key's box.
      expect(slice.box.x).toBeLessThanOrEqual(key.box.x + 1e-9)
      expect(slice.box.y).toBeLessThanOrEqual(key.box.y + 1e-9)
      expect(slice.box.x + slice.box.w).toBeGreaterThanOrEqual(key.box.x + key.box.w - 1e-9)
      expect(slice.box.y + slice.box.h).toBeGreaterThanOrEqual(key.box.y + key.box.h - 1e-9)
    }
    // Decoded once, cut once per key, at 1:1.
    expect(codec.calls.filter(c => c === 'decode')).toHaveLength(1)
    expect(codec.calls.filter(c => c.startsWith('crop '))).toHaveLength(artwork.keys.length)
    expect(codec.calls.filter(c => c.startsWith('crop ')).every(c => /^crop \d+,\d+ (\d+)x(\d+) to \1x\2$/.test(c))).toBe(true)
    expect(codec.calls.at(-1)).toBe('close')
  })

  it('cuts a JPEG picture into PNG pieces (nothing is compressed twice), carries its opacity, and leaves out keys it does not reach', async () => {
    setPictureCodec(fixtureCodec({ width: 100, height: 100 }))
    const key = artwork.keys[0]
    const picture = { ...fixturePicture(100, 100, 'image/jpeg', 'a.jpg'), box: { ...key.box }, opacity: 60 }
    const slices = await boardPictureSlices(picture, artwork.keys)
    expect([...slices.keys()]).toEqual(artwork.keys.filter(k => k.box.x < key.box.x + key.box.w && key.box.x < k.box.x + k.box.w
      && k.box.y < key.box.y + key.box.h && key.box.y < k.box.y + k.box.h).map(k => k.id))
    expect(slices.get(key.id)).toMatchObject({ opacity: 60, box: key.box })
    expect(decodePictureSrc(slices.get(key.id)?.src ?? '', BOARD_PICTURE_LIMITS.bytes)?.type).toBe('image/png')
  })

  it('decodes nothing when the picture reaches no key', async () => {
    const codec = fixtureCodec({ width: 10, height: 10 })
    setPictureCodec(codec)
    const picture = { ...fixturePicture(10, 10), box: { x: -1000, y: -1000, w: 10, h: 10 }, opacity: 100 }
    expect((await boardPictureSlices(picture, artwork.keys)).size).toBe(0)
    expect(codec.calls).toEqual([])
  })
})
