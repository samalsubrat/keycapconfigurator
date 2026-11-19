import { describe, expect, it } from 'vitest'
import { defaultTheme, type BoardPicture } from '@/app/types'
import { BOARD_PICTURE_LIMITS } from '@/lib/board-picture'
import { MAX_PICTURE_SIDE } from '@/lib/images/picture-data'
import { fixturePicture, pictureSrc, pngBytes } from '@/test/fixture-picture'
import { loadDesignModel } from '@/test/fixtures'
import { DESIGN_FILE_FORMAT, DESIGN_FILE_VERSION, parseDesign, savedDesignOf, serializeDesign, type SavedDesign } from './design-file'

const artwork = loadDesignModel()

// Larger than a picture on a key may be: a board picture has its own limits.
const board: BoardPicture = { ...fixturePicture(MAX_PICTURE_SIDE * 2, 900, 'image/jpeg', 'wrap.jpg'), box: { x: -12.5, y: 3, w: 1250, h: 350 }, opacity: 80 }

const sample: SavedDesign = {
  name: 'Wrapped',
  theme: defaultTheme,
  overrides: {},
  layers: {},
  keyboard: { language: null, subLegend: null },
  profile: 'xda',
  boardPicture: board,
  fonts: [],
}

const fileWith = (patch: Record<string, unknown>): string =>
  JSON.stringify({ ...JSON.parse(serializeDesign(sample)), ...patch })

const errorOf = (text: string): string | null => {
  const result = parseDesign(text, artwork)
  return result.ok ? null : result.error
}

describe('design files with a keycap profile and a board picture', () => {
  it('writes and reads back the profile and the board picture', () => {
    expect(DESIGN_FILE_VERSION).toBe(5)
    const file = JSON.parse(serializeDesign(sample))
    expect(file).toMatchObject({ format: DESIGN_FILE_FORMAT, version: 5, profile: 'xda', boardPicture: board })
    expect(parseDesign(serializeDesign(sample), artwork)).toEqual({ ok: true, design: sample, droppedIds: [] })
    const without = { ...sample, boardPicture: null }
    expect(parseDesign(serializeDesign(without), artwork)).toEqual({ ok: true, design: without, droppedIds: [] })
  })

  it('takes what it saves from the editor state', () => {
    const { name, ...rest } = sample
    expect(savedDesignOf({ ...rest, designName: name })).toEqual(sample)
  })

  it('opens a version 3 file with the default profile and no board picture', () => {
    const v3 = fileWith({ version: 3, profile: undefined, boardPicture: undefined, fonts: undefined })
    expect(parseDesign(v3, artwork)).toEqual({ ok: true, design: { ...sample, profile: 'cherry', boardPicture: null }, droppedIds: [] })
  })

  it('switches a profile this version does not have to the default, and says so', () => {
    expect(parseDesign(fileWith({ profile: 'sa-high' }), artwork)).toEqual({
      ok: true, design: { ...sample, profile: 'cherry' }, droppedIds: ['sa-high'],
    })
  })

  const big = pictureSrc(pngBytes(4, 4, BOARD_PICTURE_LIMITS.bytes + 1), 'image/png')
  it.each([
    ['a version 3 file with a profile', fileWith({ version: 3, boardPicture: undefined }), 'unknown field "profile"'],
    ['a version 3 file with a board picture', fileWith({ version: 3, profile: undefined }), 'unknown field "boardPicture"'],
    ['a missing profile', fileWith({ profile: undefined }), '"profile" must be a keycap profile'],
    ['a profile that is not text', fileWith({ profile: 3 }), '"profile" must be a keycap profile'],
    ['a missing board picture', fileWith({ boardPicture: undefined }), '"boardPicture" must be an object or null'],
    ['a board picture that is not an object', fileWith({ boardPicture: 'wrap.jpg' }), '"boardPicture" must be an object or null'],
    ['an unknown board picture field', fileWith({ boardPicture: { ...board, rotation: 90 } }), 'boardPicture has an unknown field "rotation"'],
    ['a board picture without data', fileWith({ boardPicture: { ...board, src: undefined } }), 'boardPicture is not a complete picture'],
    ['a board picture without a box', fileWith({ boardPicture: { ...board, box: null } }), 'boardPicture.box must be an object'],
    ['an unknown box field', fileWith({ boardPicture: { ...board, box: { ...board.box, r: 1 } } }), 'boardPicture.box has an unknown field "r"'],
    ['a box of no width', fileWith({ boardPicture: { ...board, box: { ...board.box, w: 0 } } }), 'positive w and h'],
    ['a box off the number line', fileWith({ boardPicture: { ...board, box: { ...board.box, x: '3' } } }), 'positive w and h'],
    ['an opacity over 100', fileWith({ boardPicture: { ...board, opacity: 101 } }), 'boardPicture.opacity must be from 0 to 100'],
    ['a size its data does not have', fileWith({ boardPicture: { ...board, width: 10 } }), 'its size does not match its data'],
    ['data that is not a picture', fileWith({ boardPicture: { ...board, src: 'data:image/png;base64,AAAA' } }), 'not a PNG or JPEG image'],
    ['more pixels than a board picture may have', fileWith({ boardPicture: { ...board, ...fixturePicture(BOARD_PICTURE_LIMITS.side + 1, 10) } }), `larger than ${BOARD_PICTURE_LIMITS.side} pixels`],
    ['more data than a board picture may have', fileWith({ boardPicture: { ...board, src: big, width: 4, height: 4 } }), 'larger than 3 MB'],
  ])('refuses %s', (_name, text, message) => {
    expect(errorOf(text)).toContain(message)
  })
})
