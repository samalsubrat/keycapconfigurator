import { describe, expect, it } from 'vitest'
import type { LayerEdits } from '@/app/types'
import { getLoadedFont } from '@/lib/fonts/font-store'
import { groupArtwork, measureGroups } from '@/lib/legend-geometry'
import { buildDesignLayers, partId } from '@/lib/svg/design-model'
import { centreOf } from '@/lib/svg/geometry'
import { createEditorStore } from '@/store/editor-store'
import { fixturePicture } from '@/test/fixture-picture'
import { loadDesignModel } from '@/test/fixtures'
import {
  ADDED_ICON, ADDED_ICON_SIDE, ADDED_TEXT, ADDED_TEXT_SIZE, MAX_ADDED_LAYERS,
  addLayer, canMoveLayer, composeDesign, designPictureBytes, isLayerId, keyOfLayer, moveLayer, parseAddedId,
  removeLayers, replacePicture, stackPosition,
} from './layers'

const artwork = loadDesignModel()

const KEY_A = 'key-r4c02'        // one legend: svg-text-31 "A"; 51 × 51
const KEY_BRACE = 'key-r3c12'    // two legends: svg-text-26 "{", svg-text-29 "["
const KEY_CAPS = 'key-r4c01'     // one icon: key-r4c01-icon1
const KEY_SPACE = 'key-r6c04'    // blank

function setup() {
  const store = createEditorStore()
  const get = () => store.getState()
  const design = () => composeDesign(artwork, get().layers)
  const key = (id: string) => {
    const found = design().keyById.get(id)
    if (!found) throw new Error(`no key ${id}`)
    return found
  }
  /** A key's layer ids, back to front. */
  const stack = (id: string) => key(id).parts.map(partId)
  return { store, get, design, key, stack }
}

/** Layer names of a key as the Layers panel lists them (front to back). */
function panelNames(design: ReturnType<typeof composeDesign>, keyId: string): string[] {
  for (const row of buildDesignLayers(design)) {
    const node = row.children?.find(child => child.id === keyId)
    if (node) return (node.children ?? []).map(child => child.name)
  }
  throw new Error(`no layer for ${keyId}`)
}

describe('composeDesign', () => {
  it('is the artwork itself while nothing was added, removed or reordered', () => {
    expect(composeDesign(artwork, {})).toBe(artwork)
  })

  it('lists the artwork\'s layers front to back in file order, and paints them the other way round', () => {
    const brace = artwork.keyById.get(KEY_BRACE)
    expect(brace?.parts.map(partId)).toEqual(['svg-text-29', 'svg-text-26'])
    expect(panelNames(artwork, KEY_BRACE)).toEqual(['{', '['])
    expect(panelNames(artwork, KEY_A)).toEqual(['A'])
    expect(panelNames(artwork, KEY_CAPS)).toEqual(['Icon'])
    // A blank key has no layers to list.
    expect(artwork.keyById.get(KEY_SPACE)?.parts).toEqual([])
  })

  it('turns an added text layer into a legend of its key, in front of the others', () => {
    const edits: LayerEdits = { [KEY_A]: { added: [{ id: `${KEY_A}-add1`, kind: 'text' }] } }
    const design = composeDesign(artwork, edits)
    const legend = design.legendById.get(`${KEY_A}-add1`)
    expect(legend).toMatchObject({ text: ADDED_TEXT, fontSize: ADDED_TEXT_SIZE, keyId: KEY_A, className: '' })
    expect(legend?.node.attrs.transform).toBe(`translate(${legend?.anchor.x} ${legend?.anchor.y})`)
    const key = design.keyById.get(KEY_A)
    expect(key?.legendIds).toEqual(['svg-text-31', `${KEY_A}-add1`])
    expect(key?.parts.map(partId)).toEqual(['svg-text-31', `${KEY_A}-add1`])
    expect(panelNames(design, KEY_A)).toEqual([ADDED_TEXT, 'A'])
    // The key keeps the name its own legend gives it.
    expect(key?.name).toBe('A')
    expect(design.legends).toHaveLength(artwork.legends.length + 1)
  })

  it('turns an added icon layer into a lucide icon centred on its key', () => {
    const design = composeDesign(artwork, { [KEY_SPACE]: { added: [{ id: `${KEY_SPACE}-add1`, kind: 'icon' }] } })
    const icon = design.iconById.get(`${KEY_SPACE}-add1`)
    const key = design.keyById.get(KEY_SPACE)
    if (!icon || !key) throw new Error('icon not composed')
    expect(icon.lucide).toBe(ADDED_ICON)
    expect(icon.box.w).toBe(ADDED_ICON_SIDE)
    expect(icon.box.h).toBe(ADDED_ICON_SIDE)
    expect(centreOf(icon.box).x).toBeCloseTo(centreOf(key.box).x, 2)
    expect(centreOf(icon.box).y).toBeCloseTo(centreOf(key.box).y, 2)
    expect(key.icons).toEqual([icon])
    expect(key.name).toBe('Icon key (6.25u)')
  })

  it('puts an added picture behind everything else, fitted inside its key', () => {
    const picture = fixturePicture(200, 100)
    const design = composeDesign(artwork, {
      [KEY_A]: { added: [{ id: `${KEY_A}-add1`, kind: 'text' }, { id: `${KEY_A}-add2`, kind: 'image', ...picture }] },
    })
    const key = design.keyById.get(KEY_A)
    const image = design.imageById.get(`${KEY_A}-add2`)
    if (!key || !image) throw new Error('picture not composed')
    expect(key.parts.map(partId)).toEqual([`${KEY_A}-add2`, 'svg-text-31', `${KEY_A}-add1`])
    expect(image).toMatchObject({ keyId: KEY_A, src: picture.src, width: 200, height: 100, name: 'photo.png' })
    // Twice as wide as tall: as wide as the key, half as tall, centred.
    expect(image.box.w).toBeCloseTo(key.box.w, 2)
    expect(image.box.h).toBeCloseTo(key.box.w / 2, 2)
    expect(centreOf(image.box).x).toBeCloseTo(centreOf(key.box).x, 2)
    expect(centreOf(image.box).y).toBeCloseTo(centreOf(key.box).y, 2)
    expect(panelNames(design, KEY_A)).toEqual([ADDED_TEXT, 'A', 'photo.png'])
  })

  it('leaves removed artwork layers out of the key and of the lookups', () => {
    const design = composeDesign(artwork, {
      [KEY_BRACE]: { removed: ['svg-text-26'] },
      [KEY_CAPS]: { removed: [`${KEY_CAPS}-icon1`] },
    })
    expect(design.keyById.get(KEY_BRACE)?.legendIds).toEqual(['svg-text-29'])
    expect(design.keyById.get(KEY_BRACE)?.name).toBe('[')
    expect(design.legendById.has('svg-text-26')).toBe(false)
    expect(design.keyById.get(KEY_CAPS)?.parts).toEqual([])
    expect(design.keyById.get(KEY_CAPS)?.name).toBe('Blank key (1.75u)')
    expect(design.iconById.has(`${KEY_CAPS}-icon1`)).toBe(false)
    // The artwork itself is untouched.
    expect(artwork.legendById.has('svg-text-26')).toBe(true)
    expect(artwork.keyById.get(KEY_CAPS)?.icons).toHaveLength(1)
  })

  it('follows a stored order, and gives layers the order does not know their default place', () => {
    const picture = fixturePicture(10, 10)
    const design = composeDesign(artwork, {
      [KEY_BRACE]: {
        added: [{ id: `${KEY_BRACE}-add1`, kind: 'icon' }, { id: `${KEY_BRACE}-add2`, kind: 'image', ...picture }],
        // Made before the two layers were added; names a layer that no longer exists, too.
        order: ['svg-text-26', 'gone', 'svg-text-29'],
      },
    })
    expect(design.keyById.get(KEY_BRACE)?.parts.map(partId)).toEqual([
      `${KEY_BRACE}-add2`, 'svg-text-26', 'svg-text-29', `${KEY_BRACE}-add1`,
    ])
  })

  it('keeps every untouched key, and an edited key between edits to other keys, as the same object', () => {
    const { store, design, get } = setup()
    addLayer(store, design(), KEY_A, { kind: 'text' })
    const first = design()
    expect(first.keyById.get(KEY_SPACE)).toBe(artwork.keyById.get(KEY_SPACE))
    expect(first.keyById.get(KEY_A)).not.toBe(artwork.keyById.get(KEY_A))

    addLayer(store, first, KEY_SPACE, { kind: 'icon' })
    get().setOverride([`${KEY_A}-add1`], { fill: '#ff0000' })
    const second = design()
    expect(second.keyById.get(KEY_A)).toBe(first.keyById.get(KEY_A))
    expect(second.legendById.get(`${KEY_A}-add1`)).toBe(first.legendById.get(`${KEY_A}-add1`))
    expect(second.keyById.get(KEY_SPACE)).not.toBe(first.keyById.get(KEY_SPACE))
  })

  it('knows layers from keys, and the key of each layer', () => {
    const design = composeDesign(artwork, { [KEY_A]: { added: [{ id: `${KEY_A}-add1`, kind: 'image', ...fixturePicture(4, 4) }] } })
    expect([isLayerId(design, 'svg-text-31'), isLayerId(design, `${KEY_CAPS}-icon1`), isLayerId(design, `${KEY_A}-add1`)]).toEqual([true, true, true])
    expect([isLayerId(design, KEY_A), isLayerId(design, 'fn-row'), isLayerId(design, 'nothing')]).toEqual([false, false, false])
    expect(keyOfLayer(design, `${KEY_A}-add1`)?.id).toBe(KEY_A)
    expect(keyOfLayer(design, 'svg-text-26')?.id).toBe(KEY_BRACE)
    expect(parseAddedId(`${KEY_A}-add12`)).toEqual({ keyId: KEY_A, n: 12 })
    expect(parseAddedId(`${KEY_CAPS}-icon1`)).toBeNull()
    expect(parseAddedId(`${KEY_A}-add0`)).toBeNull()
  })
})

describe('addLayer', () => {
  it('adds a text layer as one undo step, selects it, and centres it on its key (down the key, on its top face)', () => {
    const { store, get, design, key } = setup()
    const id = addLayer(store, design(), KEY_A, { kind: 'text' })
    expect(id).toBe(`${KEY_A}-add1`)
    expect(get().layers).toEqual({ [KEY_A]: { added: [{ id, kind: 'text' }] } })
    expect(get().selection).toEqual([id])
    expect(get().history.past).toHaveLength(1)

    const legend = design().legendById.get(`${KEY_A}-add1`)
    if (!legend) throw new Error('legend missing')
    const measured = measureGroups(groupArtwork(design(), [legend], []), get().overrides, get().theme, getLoadedFont)
    if (!measured.ok) throw new Error('not measured')
    expect(centreOf(measured.groups[0].box).x).toBeCloseTo(centreOf(key(KEY_A).box).x, 2)
    const face = key(KEY_A).top?.box
    if (!face) throw new Error('no top face')
    expect(centreOf(measured.groups[0].box).y).toBeCloseTo(centreOf(face).y, 2)

    get().undo()
    expect(get().layers).toEqual({})
    expect(get().overrides).toEqual({})
    get().redo()
    expect(design().legendById.has(`${KEY_A}-add1`)).toBe(true)
  })

  it('still adds the text where its font is not loaded yet', () => {
    const { store, get, design } = setup()
    expect(addLayer(store, design(), KEY_A, { kind: 'text' }, () => undefined)).toBe(`${KEY_A}-add1`)
    expect(get().overrides).toEqual({})
  })

  it('adds icons and pictures, storing a picture with its layer', () => {
    const { store, get, design, stack } = setup()
    const picture = fixturePicture(64, 32, 'image/jpeg', 'cat.jpg')
    expect(addLayer(store, design(), KEY_SPACE, { kind: 'icon' })).toBe(`${KEY_SPACE}-add1`)
    expect(addLayer(store, design(), KEY_SPACE, { kind: 'image', picture })).toBe(`${KEY_SPACE}-add2`)
    expect(get().layers[KEY_SPACE].added).toEqual([
      { id: `${KEY_SPACE}-add1`, kind: 'icon' },
      { id: `${KEY_SPACE}-add2`, kind: 'image', ...picture },
    ])
    expect(stack(KEY_SPACE)).toEqual([`${KEY_SPACE}-add2`, `${KEY_SPACE}-add1`])
    expect(get().selection).toEqual([`${KEY_SPACE}-add2`])
    expect(designPictureBytes(get().layers)).toBeGreaterThan(0)
  })

  it('numbers layers upwards, never reusing a number that is still taken', () => {
    const { store, design } = setup()
    for (let i = 0; i < 3; i++) addLayer(store, design(), KEY_A, { kind: 'text' })
    removeLayers(store, design(), [`${KEY_A}-add2`])
    expect(addLayer(store, design(), KEY_A, { kind: 'icon' })).toBe(`${KEY_A}-add4`)
  })

  it('refuses a key that does not exist, and more layers than a key can hold', () => {
    const { store, get, design } = setup()
    expect(addLayer(store, design(), 'key-r9c99', { kind: 'text' })).toBeNull()
    for (let i = 0; i < MAX_ADDED_LAYERS; i++) addLayer(store, design(), KEY_A, { kind: 'icon' })
    expect(get().notice).toBeNull()
    expect(addLayer(store, design(), KEY_A, { kind: 'icon' })).toBeNull()
    expect(get().notice).toMatchObject({ kind: 'error', text: expect.stringContaining(`${MAX_ADDED_LAYERS} added layers`) })
    expect(get().layers[KEY_A].added).toHaveLength(MAX_ADDED_LAYERS)
  })
})

describe('removeLayers', () => {
  it('takes an added layer out again, with its overrides, and selects its key', () => {
    const { store, get, design } = setup()
    const id = addLayer(store, design(), KEY_A, { kind: 'text' })
    if (!id) throw new Error('not added')
    get().setOverride([id], { text: 'Hi', fill: '#ff0000' })
    expect(removeLayers(store, design(), [id])).toBe(true)
    expect(get().layers).toEqual({})
    expect(get().overrides).toEqual({})
    expect(get().selection).toEqual([KEY_A])
    get().undo()
    expect(get().overrides[id]).toMatchObject({ text: 'Hi', fill: '#ff0000' })
    expect(design().legendById.has(id)).toBe(true)
  })

  it('marks a layer of the artwork as removed, as one undo step', () => {
    const { store, get, design, stack } = setup()
    get().setOverride(['svg-text-26'], { fill: '#00ff00' })
    const before = get().history.past.length
    expect(removeLayers(store, design(), ['svg-text-26', `${KEY_CAPS}-icon1`])).toBe(true)
    expect(get().layers).toEqual({ [KEY_BRACE]: { removed: ['svg-text-26'] }, [KEY_CAPS]: { removed: [`${KEY_CAPS}-icon1`] } })
    expect(get().overrides).toEqual({})
    expect(stack(KEY_BRACE)).toEqual(['svg-text-29'])
    expect(get().selection).toEqual([KEY_BRACE, KEY_CAPS])
    expect(get().history.past).toHaveLength(before + 1)
    get().undo()
    expect(get().layers).toEqual({})
    expect(get().overrides).toEqual({ 'svg-text-26': { fill: '#00ff00' } })
  })

  it('does not delete keys, or anything it does not know', () => {
    const { store, get, design } = setup()
    get().select([KEY_A])
    expect(removeLayers(store, design(), [KEY_A, 'fn-row', 'nothing'])).toBe(false)
    expect(get().layers).toEqual({})
    expect(get().history.past).toHaveLength(0)
    expect(get().selection).toEqual([KEY_A])
  })

  it('drops a deleted layer from a stored order', () => {
    const { store, get, design } = setup()
    moveLayer(store, design(), 'svg-text-26', 'backward')
    removeLayers(store, design(), ['svg-text-29'])
    expect(get().layers[KEY_BRACE]).toEqual({ removed: ['svg-text-29'], order: ['svg-text-26'] })
  })
})

describe('moveLayer', () => {
  it('moves a layer one step forward or backward in its key, as an undo step each', () => {
    const { store, get, design, stack } = setup()
    expect(stack(KEY_BRACE)).toEqual(['svg-text-29', 'svg-text-26'])
    expect(stackPosition(design(), 'svg-text-26')).toMatchObject({ index: 1, count: 2 })
    expect(canMoveLayer(design(), 'svg-text-26', 'forward')).toBe(false)
    expect(moveLayer(store, design(), 'svg-text-26', 'forward')).toBe(false)
    expect(get().history.past).toHaveLength(0)

    expect(moveLayer(store, design(), 'svg-text-26', 'backward')).toBe(true)
    expect(stack(KEY_BRACE)).toEqual(['svg-text-26', 'svg-text-29'])
    expect(panelNames(design(), KEY_BRACE)).toEqual(['[', '{'])
    expect(canMoveLayer(design(), 'svg-text-26', 'backward')).toBe(false)
    get().undo()
    expect(stack(KEY_BRACE)).toEqual(['svg-text-29', 'svg-text-26'])
  })

  it('lets a picture be brought in front of a legend', () => {
    const { store, design, stack } = setup()
    const id = addLayer(store, design(), KEY_A, { kind: 'image', picture: fixturePicture(8, 8) })
    if (!id) throw new Error('not added')
    expect(stack(KEY_A)).toEqual([id, 'svg-text-31'])
    expect(moveLayer(store, design(), id, 'forward')).toBe(true)
    expect(stack(KEY_A)).toEqual(['svg-text-31', id])
    // Later layers still take their default place around the stored order.
    const text = addLayer(store, design(), KEY_A, { kind: 'text' })
    const behind = addLayer(store, design(), KEY_A, { kind: 'image', picture: fixturePicture(8, 8) })
    expect(stack(KEY_A)).toEqual([behind, 'svg-text-31', id, text])
  })

  it('does nothing for keys and unknown ids', () => {
    const { store, design } = setup()
    expect(moveLayer(store, design(), KEY_A, 'forward')).toBe(false)
    expect(stackPosition(design(), 'nothing')).toBeNull()
  })
})

describe('replacePicture', () => {
  it('swaps the picture of a picture layer and keeps how it was placed', () => {
    const { store, get, design } = setup()
    const id = addLayer(store, design(), KEY_A, { kind: 'image', picture: fixturePicture(8, 8) })
    if (!id) throw new Error('not added')
    get().setOverride([id], { rotation: 90, opacity: 50 })
    const next = fixturePicture(30, 10, 'image/jpeg', 'wide.jpg')
    expect(replacePicture(store, id, next)).toBe(true)
    expect(get().layers[KEY_A].added).toEqual([{ id, kind: 'image', ...next }])
    expect(get().overrides[id]).toEqual({ rotation: 90, opacity: 50 })
    expect(design().imageById.get(id)).toMatchObject({ width: 30, height: 10, name: 'wide.jpg' })
  })

  it('only replaces pictures', () => {
    const { store, get, design } = setup()
    const text = addLayer(store, design(), KEY_A, { kind: 'text' })
    if (!text) throw new Error('not added')
    const before = get().layers
    expect(replacePicture(store, text, fixturePicture(8, 8))).toBe(false)
    expect(replacePicture(store, 'svg-text-31', fixturePicture(8, 8))).toBe(false)
    expect(get().layers).toBe(before)
  })
})
