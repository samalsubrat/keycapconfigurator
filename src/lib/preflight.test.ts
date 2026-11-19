import { beforeAll, describe, expect, it } from 'vitest'
import { defaultTheme, type BoardPicture, type ElementOverrides, type LayerEdits } from '@/app/types'
import { BOARD_PICTURE_LAYER_ID } from '@/lib/board-picture'
import { variantKey } from '@/lib/fonts/catalog'
import { ensureFont, fontStore, getLoadedFont } from '@/lib/fonts/font-store'
import { legendFontSpec } from '@/lib/fonts/legend-outline'
import { composeDesign } from '@/lib/layers'
import { slotMap } from '@/lib/slot-map'
import { keyTops } from '@/lib/svg/key-tops'
import { fixturePicture } from '@/test/fixture-picture'
import { loadDesignModel, loadTemplateModel } from '@/test/fixtures'
import { MIN_PRINT_DPI, preflight, turnedBox, type PreflightInput } from './preflight'

const artwork = loadDesignModel()
const templates = { 'R1-R2': loadTemplateModel('R1-R2'), 'R3-R4': loadTemplateModel('R3-R4') }
const tops = keyTops(artwork, templates, slotMap)
const KEY_A = 'key-r4c02'
const A = 'svg-text-31'

beforeAll(async () => {
  for (const legend of artwork.legends) {
    const spec = legendFontSpec(legend, undefined, defaultTheme)
    await ensureFont(spec.family, spec.weight, spec.style).catch(() => {})
  }
})

function run(options: { overrides?: ElementOverrides; layers?: LayerEdits; hidden?: string[]; board?: BoardPicture | null; patch?: Partial<PreflightInput> } = {}) {
  const design = composeDesign(artwork, options.layers ?? {})
  return preflight({
    design,
    overrides: options.overrides ?? {},
    theme: defaultTheme,
    hiddenIds: new Set(options.hidden ?? []),
    tops,
    boardPicture: options.board ?? null,
    fontOf: getLoadedFont,
    fontStatus: fontStore.getState().variants,
    shaperReady: false,
    ...options.patch,
  })
}
const about = (result: ReturnType<typeof run>, elementId: string) => result.issues.filter(i => i.elementId === elementId)

describe('turnedBox', () => {
  it('turns and flips a box about the pivot, keeping the offset outermost', () => {
    const box = { x: 10, y: 0, w: 10, h: 4 }
    expect(turnedBox(box, { x: 0, y: 0 }, undefined)).toBe(box)
    const turned = turnedBox(box, { x: 0, y: 0 }, { rotation: 90 })
    expect(turned.x).toBeCloseTo(-4, 9)
    expect(turned.y).toBeCloseTo(10, 9)
    expect(turned.w).toBeCloseTo(4, 9)
    expect(turned.h).toBeCloseTo(10, 9)
    expect(turnedBox(box, { x: 0, y: 0 }, { flipX: true })).toEqual({ x: -20, y: 0, w: 10, h: 4 })
    // Offset by 5: flipped about the pivot first, then moved.
    expect(turnedBox({ x: 15, y: 0, w: 10, h: 4 }, { x: 0, y: 0 }, { flipX: true, dx: 5 })).toEqual({ x: -15, y: 0, w: 10, h: 4 })
  })
})

describe('preflight', () => {
  it('finds a character the font has no glyph for, as a problem', () => {
    const result = run({ overrides: { [A]: { text: 'A語' } } })
    expect(about(result, A)).toEqual([expect.objectContaining({ kind: 'missing-glyph', severity: 'error', keyId: KEY_A })])
    expect(about(result, A)[0].message).toContain('“語”')
  })

  it('reports a font that failed to load, and waits for one still loading', () => {
    const spec = legendFontSpec(artwork.legendById.get(A) ?? artwork.legends[0], undefined, defaultTheme)
    const failed = run({ patch: { fontStatus: { [variantKey(spec.family, spec.weight, spec.style)]: 'error' } } })
    expect(about(failed, A)).toEqual([expect.objectContaining({ kind: 'font-error', severity: 'error' })])
    const loading = run({ patch: { fontOf: () => undefined } })
    expect(loading.pending).toBeGreaterThan(50)
    expect(loading.issues.filter(i => i.kind === 'missing-glyph' || i.kind === 'off-top' && i.elementId.startsWith('svg-text'))).toEqual([])
  })

  it('finds artwork moved off the keycap top, with rotation taken into account', () => {
    expect(about(run(), A)).toEqual([])
    const moved = run({ overrides: { [A]: { dx: 30 } } })
    expect(about(moved, A)).toEqual([expect.objectContaining({ kind: 'off-top', severity: 'warning' })])
    expect(about(moved, A)[0].message).toMatch(/runs [\d.]+ units past the keycap top \(right\)/)
    // A legend near the top-left corner, turned half a turn about the key's centre, lands near the bottom-right: still on the top face.
    const icon = 'key-r4c01-icon1'
    expect(about(run(), icon)).toEqual([])
    expect(about(run({ overrides: { [icon]: { dy: -20 } } }), icon)).toEqual([expect.objectContaining({ kind: 'off-top' })])
    expect(about(run({ overrides: { [icon]: { rotation: 180 } } }), icon).filter(i => i.kind === 'off-top')).toEqual([])
  })

  it('finds legends and icons that barely stand out from their cap, counting opacity', () => {
    expect(about(run({ overrides: { [A]: { fill: '#eeeeee' } } }), A)).toEqual([expect.objectContaining({ kind: 'low-contrast', severity: 'warning' })])
    expect(about(run({ overrides: { [A]: { opacity: 15 } } }), A)).toEqual([expect.objectContaining({ kind: 'low-contrast' })])
    // On a dark cap, a dark legend is the problem.
    expect(about(run({ overrides: { [KEY_A]: { fill: '#111111' } } }), A)).toEqual([expect.objectContaining({ kind: 'low-contrast' })])
    expect(about(run({ overrides: { [KEY_A]: { fill: '#111111' }, [A]: { fill: '#ffffff' } } }), A)).toEqual([])
  })

  it('does not judge contrast where a picture is under the legend', () => {
    const layers: LayerEdits = { [KEY_A]: { added: [{ id: `${KEY_A}-add1`, kind: 'image', ...fixturePicture(1000, 1000) }] } }
    expect(about(run({ layers, overrides: { [A]: { fill: '#eeeeee' } } }), A)).toEqual([])
    const board = { ...fixturePicture(4000, 1300), box: { x: 0, y: 0, w: 1300, h: 420 }, opacity: 100 }
    expect(about(run({ board, overrides: { [A]: { fill: '#eeeeee' } } }), A)).toEqual([])
    // A hidden board picture does not count.
    expect(about(run({ board, hidden: [BOARD_PICTURE_LAYER_ID], overrides: { [A]: { fill: '#eeeeee' } } }), A)).toHaveLength(1)
  })

  it('finds pictures that would print soft', () => {
    const picture = `${KEY_A}-add1`
    const small: LayerEdits = { [KEY_A]: { added: [{ id: picture, kind: 'image', ...fixturePicture(40, 40, 'image/png', 'tiny.png') }] } }
    expect(about(run({ layers: small }), picture)).toEqual([expect.objectContaining({ kind: 'low-resolution', severity: 'warning', keyId: KEY_A })])
    expect(about(run({ layers: small }), picture)[0].message).toContain('“tiny.png”')
    const sharp: LayerEdits = { [KEY_A]: { added: [{ id: picture, kind: 'image', ...fixturePicture(400, 400) }] } }
    expect(about(run({ layers: sharp }), picture)).toEqual([])
    // Scaled up four times, the same picture goes soft.
    expect(about(run({ layers: sharp, overrides: { [picture]: { scaleX: 8, scaleY: 8 } } }), picture)).toHaveLength(1)

    const soft = { ...fixturePicture(1000, 300), box: { x: 0, y: 0, w: 1000 * 72 / (MIN_PRINT_DPI - 10), h: 300 }, opacity: 100 }
    expect(about(run({ board: soft }), BOARD_PICTURE_LAYER_ID)).toEqual([expect.objectContaining({ kind: 'low-resolution', keyId: null })])
    const fine = { ...soft, box: { ...soft.box, w: 1000 * 72 / (MIN_PRINT_DPI + 10) } }
    expect(about(run({ board: fine }), BOARD_PICTURE_LAYER_ID)).toEqual([])
  })

  it('skips what is hidden, and lists problems before warnings', () => {
    expect(about(run({ hidden: [A], overrides: { [A]: { text: '語', fill: '#ffffff' } } }), A)).toEqual([])
    expect(about(run({ hidden: [KEY_A], overrides: { [A]: { text: '語' } } }), A)).toEqual([])
    const result = run({ overrides: { 'svg-text-87': { fill: '#fefefe' }, [A]: { text: '語' } } })
    const kinds = result.issues.map(i => i.severity)
    expect(kinds.indexOf('error')).toBeLessThan(kinds.lastIndexOf('warning'))
    expect(kinds.lastIndexOf('error')).toBeLessThan(kinds.indexOf('warning'))
    expect(new Set(result.issues.map(i => i.id)).size).toBe(result.issues.length)
  })
})
