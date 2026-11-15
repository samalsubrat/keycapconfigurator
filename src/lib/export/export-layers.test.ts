import { beforeAll, describe, expect, it } from 'vitest'
import { defaultTheme, type ElementOverrides, type LayerEdits } from '@/app/types'
import { getLoadedFont } from '@/lib/fonts/font-store'
import { ensureIcon, getLoadedIcon } from '@/lib/icons/lucide'
import { ADDED_ICON, composeDesign } from '@/lib/layers'
import { slotMap } from '@/lib/slot-map'
import { centreOf, contains, elementBox, grow, parseTransform } from '@/lib/svg/geometry'
import { placeOnTemplate, TURNED_KEY_ROTATION } from '@/lib/svg/template-placement'
import { SHEETS } from '@/lib/svg/template-model'
import { descendants, parseSvg, type SvgNode } from '@/lib/svg/tree'
import { fixturePicture } from '@/test/fixture-picture'
import { loadDesignModel, loadTemplateModel, readPublicFile } from '@/test/fixtures'
import { clipIdOf, ExportError, exportTemplateSvg, iconsNeeded, LEGENDS_GROUP_ID, type ExportInput } from './export-template'

const artwork = loadDesignModel()
const round = (n: number): number => Math.round(n * 1000) / 1000

// "A" is printed on R1-R2.
const KEY_A = 'key-r4c02'
const TEXT = `${KEY_A}-add1`
const ICON = `${KEY_A}-add2`
const PICTURE = `${KEY_A}-add3`
const picture = fixturePicture(200, 100, 'image/jpeg', 'cat.jpg')
const edits: LayerEdits = {
  [KEY_A]: { added: [{ id: TEXT, kind: 'text' }, { id: ICON, kind: 'icon' }, { id: PICTURE, kind: 'image', ...picture }] },
}

function input(layers: LayerEdits, overrides: ElementOverrides = {}, hidden: string[] = []): ExportInput {
  return {
    source: readPublicFile(SHEETS['R1-R2'].file),
    template: loadTemplateModel('R1-R2'),
    design: composeDesign(artwork, layers),
    slotMap,
    overrides,
    theme: defaultTheme,
    hiddenIds: new Set(hidden),
    fontOf: getLoadedFont,
    iconOf: getLoadedIcon,
  }
}

function exported(layers: LayerEdits, overrides: ElementOverrides = {}, hidden: string[] = []) {
  const svg = exportTemplateSvg(input(layers, overrides, hidden))
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0)
  const root = parseSvg(svg)
  const legends = root.children.find(c => c.attrs.id === LEGENDS_GROUP_ID)
  const keyGroup = legends?.children.find(c => c.attrs.id === KEY_A)
  if (!legends || !keyGroup) throw new Error('key not exported')
  const byId = (id: string): SvgNode | undefined => descendants(legends).find(n => n.attrs.id === id)
  return { svg, root, legends, keyGroup, byId }
}

beforeAll(async () => {
  await ensureIcon(ADDED_ICON)
})

describe('added layers in the export', () => {
  it('outlines an added text like any legend, with its overrides', () => {
    const { byId } = exported(edits, { [TEXT]: { text: 'Hi', fill: '#ff0000', fontSize: 20 } })
    const path = byId(TEXT)
    expect(path?.tag).toBe('path')
    expect(path?.attrs.fill).toBe('#ff0000')
    expect(path?.attrs.d.length).toBeGreaterThan(10)
    // The fixture font draws 700/1000 em tall boxes: 14 units at 20px.
    expect(elementBox({ tag: 'path', attrs: { d: path?.attrs.d ?? '' }, children: [], text: '' })?.h).toBeCloseTo(14, 2)
  })

  it('writes an added icon as lucide shapes, and lists it among the icons to load', () => {
    expect(iconsNeeded(input(edits))).toEqual([ADDED_ICON])
    expect(iconsNeeded(input(edits, { [ICON]: { icon: 'heart' } }))).toEqual(['heart'])
    const { byId } = exported(edits, { [ICON]: { fill: '#0000ff' } })
    const icon = byId(ICON)
    const shapes = icon?.children[0]
    expect(shapes?.attrs.stroke).toBe('#0000ff')
    expect(shapes?.attrs.fill).toBe('none')
    expect(shapes?.children.length).toBeGreaterThan(0)
  })

  it('embeds a picture with its data, stretched over its box and cropped to its key', () => {
    const { byId, keyGroup, legends } = exported(edits)
    const key = composeDesign(artwork, edits).keyById.get(KEY_A)
    const image = byId(PICTURE)
    if (!key || !image) throw new Error('picture not exported')
    const box = key.images[0].box
    expect(image.tag).toBe('image')
    expect(image.attrs['xlink:href']).toBe(picture.src)
    expect(image.attrs.preserveAspectRatio).toBe('none')
    expect([image.attrs.x, image.attrs.y, image.attrs.width, image.attrs.height].map(Number)).toEqual([box.x, box.y, box.w, box.h])
    expect(image.attrs.transform).toBeUndefined()
    expect(image.attrs.opacity).toBeUndefined()

    const clip = keyGroup.children[0]
    expect(clip.tag).toBe('clipPath')
    expect(clip.attrs.id).toBe(clipIdOf(key))
    expect(clip.children[0].attrs.d).toBe(key.node.attrs.d)
    const wrapper = keyGroup.children.find(c => c.children.includes(image))
    expect(wrapper?.attrs['clip-path']).toBe(`url(#${clipIdOf(key)})`)
    // The prefix of xlink:href is declared where it is used.
    expect(legends.attrs['xmlns:xlink']).toBe('http://www.w3.org/1999/xlink')
  })

  it('moves, turns and fades a picture as on screen', () => {
    const { byId } = exported(edits, { [PICTURE]: { dx: 5, dy: -2, rotation: 90, opacity: 40, scaleX: 2, scaleY: 2, flipX: true } })
    const image = byId(PICTURE)
    expect(image?.attrs.opacity).toBe('0.4')
    expect(image?.attrs.transform).toContain('translate(5 -2)')
    expect(image?.attrs.transform).toContain('rotate(90 ')
    expect(image?.attrs.transform).toContain('scale(-1 1)')
    expect(image?.attrs.transform).toContain('scale(2 2)')
  })

  it('writes a key\'s layers back to front, following a changed order', () => {
    const ids = (layers: LayerEdits) => exported(layers).keyGroup.children
      .filter(c => c.tag !== 'clipPath')
      .map(c => c.attrs.id ?? c.children[0]?.attrs.id)
    expect(ids(edits)).toEqual([PICTURE, 'svg-text-31', TEXT, ICON])
    const reordered: LayerEdits = { [KEY_A]: { ...edits[KEY_A], order: ['svg-text-31', PICTURE, ICON, TEXT] } }
    expect(ids(reordered)).toEqual(['svg-text-31', PICTURE, ICON, TEXT])
  })

  it('leaves out removed and hidden layers, and the picture plumbing with them', () => {
    const removed = exported({ [KEY_A]: { ...edits[KEY_A], removed: ['svg-text-31'] } })
    expect(removed.byId('svg-text-31')).toBeUndefined()
    expect(removed.byId(TEXT)).toBeDefined()

    const hidden = exported(edits, {}, [PICTURE, ICON])
    expect(hidden.byId(PICTURE)).toBeUndefined()
    expect(hidden.byId(ICON)).toBeUndefined()
    expect(hidden.svg).not.toContain('clipPath')
    expect(hidden.svg).not.toContain('xmlns:xlink')
    expect(hidden.svg).not.toContain('data:image')
  })

  it('exports a key that carries only a picture', () => {
    const KEY_SPACE = 'key-r6c04'
    const svg = exportTemplateSvg(input({ [KEY_SPACE]: { added: [{ id: `${KEY_SPACE}-add1`, kind: 'image', ...picture }] } }))
    const group = descendants(parseSvg(svg)).find(n => n.attrs.id === KEY_SPACE && n.tag === 'g')
    expect(group?.attrs['data-name']).toContain('Picture key (6.25u)')
    expect(group?.children.map(c => c.tag)).toEqual(['clipPath', 'g'])
  })

  it('turns a tall key with everything on it into its slot that lies on its side', () => {
    const KEY_PLUS = 'key-r3c21'   // numpad "+", 1 × 2u, printed in the "ADD" slot
    const layers: LayerEdits = { [KEY_PLUS]: { added: [{ id: `${KEY_PLUS}-add1`, kind: 'image', ...picture }] } }
    const data = input(layers)
    const placement = placeOnTemplate(data.design, data.template, slotMap).find(p => p.key.id === KEY_PLUS)
    if (!placement) throw new Error('+ not placed')
    expect(placement.rotation).toBe(TURNED_KEY_ROTATION)

    const group = descendants(parseSvg(exportTemplateSvg(data))).find(n => n.attrs.id === KEY_PLUS && n.tag === 'g')
    if (!group) throw new Error('+ not exported')
    expect(group.attrs.transform).toBe(placement.transform)
    expect(group.attrs.transform).toBe(
      `translate(${round(centreOf(placement.slot.box).x)} ${round(centreOf(placement.slot.box).y)}) rotate(${TURNED_KEY_ROTATION}) `
      + `translate(${round(-centreOf(placement.key.box).x)} ${round(-centreOf(placement.key.box).y)})`,
    )
    // The crop (the key's outline) and the legend are inside the turned group, so they turn with it.
    const m = parseTransform(group.attrs.transform)
    const clip = group.children.find(c => c.tag === 'clipPath')
    const outline = elementBox({ tag: 'path', attrs: { d: clip?.children[0].attrs.d ?? '' }, children: [], text: '' }, m)
    const painted = grow(placement.slot.box, placement.slot.strokeWidth / 2)
    if (!outline) throw new Error('no crop')
    expect(outline.w).toBeGreaterThan(outline.h * 1.5)
    expect(centreOf(outline).x).toBeCloseTo(centreOf(placement.slot.box).x, 1)
    expect(centreOf(outline).y).toBeCloseTo(centreOf(placement.slot.box).y, 1)
    expect(outline.x).toBeGreaterThan(painted.x)
    expect(outline.x + outline.w).toBeLessThan(painted.x + painted.w)
    const legend = group.children.find(c => c.attrs.id?.startsWith('svg-text-'))
    const legendBox = legend ? elementBox(legend, m) : null
    if (!legendBox) throw new Error('no legend')
    expect(contains(placement.slot.box, centreOf(legendBox).x, centreOf(legendBox).y)).toBe(true)
  })

  it('changes the template file itself no more than an export without layers does', () => {
    const plain = exportTemplateSvg(input({}))
    const withLayers = exportTemplateSvg(input(edits))
    const cut = (svg: string) => svg.slice(0, svg.indexOf(`<g id="${LEGENDS_GROUP_ID}"`))
    expect(cut(withLayers)).toBe(cut(plain))
    expect(withLayers.trimEnd().endsWith('</svg>')).toBe(true)
    // And without layers nothing about pictures is written at all.
    expect(plain).not.toContain('xlink')
  })

  it('refuses an added icon whose shapes are not loaded', () => {
    const run = () => exportTemplateSvg({ ...input(edits), iconOf: () => undefined })
    expect(run).toThrow(ExportError)
    expect(run).toThrow(`(${ICON}): icon "${ADDED_ICON}" is not loaded`)
  })
})
