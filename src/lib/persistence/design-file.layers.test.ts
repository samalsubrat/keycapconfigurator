import { describe, expect, it } from 'vitest'
import { defaultTheme } from '@/app/types'
import { MAX_ADDED_LAYERS } from '@/lib/layers'
import { fixturePicture, pictureSrc, pngBytes } from '@/test/fixture-picture'
import { loadDesignModel } from '@/test/fixtures'
import { DESIGN_FILE_FORMAT, DESIGN_FILE_VERSION, parseDesign, serializeDesign, type SavedDesign } from './design-file'

const artwork = loadDesignModel()

const KEY_A = 'key-r4c02'        // svg-text-31 "A"
const KEY_BRACE = 'key-r3c12'    // svg-text-26 "{", svg-text-29 "["
const KEY_CAPS = 'key-r4c01'     // key-r4c01-icon1
const TEXT = `${KEY_A}-add1`
const ICON = `${KEY_A}-add2`
const PICTURE = `${KEY_A}-add3`
const picture = fixturePicture(120, 80, 'image/jpeg', 'cat.jpg')

const sample: SavedDesign = {
  name: 'Layers',
  theme: { ...defaultTheme },
  overrides: {
    [TEXT]: { text: 'Hi', fontSize: 9, fill: '#ff0000', dx: -3 },
    [ICON]: { icon: 'heart', scaleX: 2, scaleY: 2 },
    [PICTURE]: { opacity: 60, rotation: 90, dx: 4, scaleX: 1.5, scaleY: 1.5, flipX: true },
  },
  layers: {
    [KEY_A]: {
      added: [{ id: TEXT, kind: 'text' }, { id: ICON, kind: 'icon' }, { id: PICTURE, kind: 'image', ...picture }],
      order: [TEXT, PICTURE, 'svg-text-31', ICON],
    },
    [KEY_BRACE]: { removed: ['svg-text-26'] },
  },
  keyboard: { language: null, subLegend: null },
  profile: 'cherry',
  boardPicture: null,
  fonts: [],
}

const fileWith = (patch: Record<string, unknown>): string =>
  JSON.stringify({ ...JSON.parse(serializeDesign(sample)), ...patch })
const layersWith = (keyLayers: unknown, keyId = KEY_A): string => fileWith({ overrides: {}, layers: { [keyId]: keyLayers } })

describe('design files with layers', () => {
  it('round-trips added, removed and reordered layers with their overrides and pictures', () => {
    expect(parseDesign(serializeDesign(sample), artwork)).toEqual({ ok: true, design: sample, droppedIds: [] })
  })

  it('opens a version 1 file, which had no layers', () => {
    expect(DESIGN_FILE_VERSION).toBe(5)
    const v1 = JSON.stringify({
      format: DESIGN_FILE_FORMAT, version: 1, name: 'Old', theme: defaultTheme, overrides: { 'svg-text-31': { text: 'Ä' } },
    })
    expect(parseDesign(v1, artwork)).toEqual({
      ok: true,
      design: { name: 'Old', theme: defaultTheme, overrides: { 'svg-text-31': { text: 'Ä' } }, layers: {}, keyboard: { language: null, subLegend: null }, profile: 'cherry', boardPicture: null, fonts: [] },
      droppedIds: [],
    })
  })

  it('checks the overrides of an added layer by what the layer is', () => {
    const refused = (overrides: Record<string, unknown>) => {
      const result = parseDesign(fileWith({ overrides }), artwork)
      return result.ok ? null : result.error
    }
    expect(refused({ [PICTURE]: { fill: '#ff0000' } })).toContain(`overrides["${PICTURE}"].fill does not apply to a picture`)
    expect(refused({ [PICTURE]: { icon: 'heart' } })).toContain('does not apply to a picture')
    expect(refused({ [ICON]: { fontSize: 12 } })).toContain('does not apply to an icon')
    expect(refused({ [TEXT]: { icon: 'heart' } })).toContain('does not apply to a legend')
    expect(refused({ [TEXT]: { fontSize: 12 }, [ICON]: { fill: '#00ff00' }, [PICTURE]: { opacity: 10 } })).toBeNull()
  })

  it('leaves out, and lists, what the artwork does not have', () => {
    const result = parseDesign(fileWith({
      overrides: { ...sample.overrides, 'svg-text-26': { fill: '#00ff00' }, 'key-r9c99-add1': { text: 'x' } },
      layers: {
        ...sample.layers,
        'key-r9c99': { added: [{ id: 'key-r9c99-add1', kind: 'text' }] },
        // A legend of another key cannot be removed from this one.
        [KEY_CAPS]: { removed: ['svg-text-31', 'svg-text-9999'] },
      },
    }), artwork)
    // The override of a removed legend goes too: the legend is no longer in the design.
    expect(result).toEqual({
      ok: true,
      design: sample,
      droppedIds: ['key-r9c99', 'svg-text-31', 'svg-text-9999', 'svg-text-26', 'key-r9c99-add1'],
    })
  })

  it('keeps of a stored order only the layers that exist, and drops empty entries', () => {
    const result = parseDesign(fileWith({
      overrides: {},
      layers: {
        [KEY_BRACE]: { removed: ['svg-text-26'], order: ['svg-text-26', 'nothing', 'svg-text-29'] },
        [KEY_CAPS]: { added: [], removed: [], order: [] },
      },
    }), artwork)
    expect(result.ok && result.design.layers).toEqual({ [KEY_BRACE]: { removed: ['svg-text-26'], order: ['svg-text-29'] } })
  })

  it.each([
    ['layers that are not an object', fileWith({ layers: [] }), '"layers" must be an object'],
    ['a version 2 file without layers', fileWith({ layers: undefined }), '"layers" must be an object'],
    ['a version 1 file with layers', fileWith({ version: 1, keyboard: undefined }), 'unknown field "layers"'],
    ['key layers that are not an object', layersWith('x'), `layers["${KEY_A}"] must be an object`],
    ['an unknown field on a key', layersWith({ hidden: [] }), 'unknown field "hidden"'],
    ['added layers that are not a list', layersWith({ added: {} }), 'added must be a list'],
    [
      'more added layers than a key can hold',
      layersWith({ added: Array.from({ length: MAX_ADDED_LAYERS + 1 }, (_, i) => ({ id: `${KEY_A}-add${i + 1}`, kind: 'text' })) }),
      `at most ${MAX_ADDED_LAYERS} layers`,
    ],
    ['an added layer that is not an object', layersWith({ added: ['x'] }), 'added[0] must be an object'],
    ['a layer id of another key', layersWith({ added: [{ id: `${KEY_BRACE}-add1`, kind: 'text' }] }), `is not a layer id of ${KEY_A}`],
    ['an id of the artwork as a layer id', layersWith({ added: [{ id: 'svg-text-31', kind: 'text' }] }), 'is not a layer id'],
    ['an unknown kind of layer', layersWith({ added: [{ id: TEXT, kind: 'video' }] }), 'kind is invalid'],
    ['a text layer with a picture in it', layersWith({ added: [{ id: TEXT, kind: 'text', src: picture.src }] }), 'unknown field "src"'],
    ['the same layer twice', layersWith({ added: [{ id: TEXT, kind: 'text' }, { id: TEXT, kind: 'icon' }] }), `has "${TEXT}" twice`],
    ['a picture without its data', layersWith({ added: [{ id: PICTURE, kind: 'image', width: 1, height: 1, name: 'a' }] }), 'not a complete picture'],
    [
      'a picture whose size is not that of its data',
      layersWith({ added: [{ id: PICTURE, kind: 'image', ...picture, width: 999 }] }),
      'cannot be used: its size does not match its data',
    ],
    [
      'a picture that links to a file',
      layersWith({ added: [{ id: PICTURE, kind: 'image', ...picture, src: 'https://example.com/cat.jpg' }] }),
      'cannot be used: it is not a PNG or JPEG data URL',
    ],
    [
      'a picture that is another kind of file',
      layersWith({ added: [{ id: PICTURE, kind: 'image', ...picture, src: `data:image/jpeg;base64,${btoa('<svg onload="x"/>      ')}` }] }),
      'cannot be used: its data is not a PNG or JPEG image',
    ],
    [
      'PNG data declared as JPEG',
      layersWith({ added: [{ id: PICTURE, kind: 'image', ...picture, src: pictureSrc(pngBytes(120, 80), 'image/jpeg') }] }),
      'does not match its declared type',
    ],
    ['removed layers that are not a list', layersWith({ removed: 'svg-text-31' }), 'removed must be a list of ids'],
    ['a removed layer listed twice', layersWith({ removed: ['svg-text-31', 'svg-text-31'] }), 'removed must be a list of different ids'],
    ['an order that holds something other than ids', layersWith({ order: [1, 2] }), 'order must be a list of different ids'],
  ])('refuses %s as a whole', (_case, text, message) => {
    const result = parseDesign(text, artwork)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain(message)
  })
})
