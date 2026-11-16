import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { defaultTheme, type ElementOverrides } from '@/app/types'
import { addFontBytes, getLoadedFont } from '@/lib/fonts/font-store'
import { ensureShaper, shaperReady } from '@/lib/fonts/shaping'
import { getLoadedIcon } from '@/lib/icons/lucide'
import { subLegendId, type KeyboardSettings } from '@/lib/keyboard/apply'
import { composeDesign } from '@/lib/layers'
import { slotMap } from '@/lib/slot-map'
import { centreOf, contains, elementBox, grow, parseTransform, type Box } from '@/lib/svg/geometry'
import { placeOnTemplate } from '@/lib/svg/template-placement'
import { SHEETS, type SheetId } from '@/lib/svg/template-model'
import { descendants, parseSvg, type SvgNode } from '@/lib/svg/tree'
import { loadDesignModel, loadTemplateModel, readPublicFile } from '@/test/fixtures'
import { ExportError, exportTemplateSvg, fontsNeeded, LEGENDS_GROUP_ID, shapingNeeded, type ExportInput } from './export-template'

const artwork = loadDesignModel()
const KEY_A = 'key-r4c02'   // printed on R1-R2
beforeAll(() => {
  // After the shared setup, which resets the fonts to the fixtures.
  const deva = readFileSync(resolve(process.cwd(), 'src/test/fonts/NotoSansDevanagari-SemiBold.ttf'))
  addFontBytes(deva.buffer.slice(deva.byteOffset, deva.byteOffset + deva.byteLength), 'NotoSansDevanagari-SemiBold.ttf')
})

function input(keyboard: KeyboardSettings, overrides: ElementOverrides = {}, sheet: SheetId = 'R1-R2'): ExportInput {
  return {
    source: readPublicFile(SHEETS[sheet].file),
    template: loadTemplateModel(sheet),
    design: composeDesign(artwork, {}, keyboard),
    slotMap,
    overrides,
    theme: defaultTheme,
    hiddenIds: new Set(),
    fontOf: getLoadedFont,
    iconOf: getLoadedIcon,
  }
}

/** A path of the export, and its box on the sheet (its key group's transform applied). */
function exportedBox(svg: string, id: string): { path: SvgNode; box: Box } {
  const legends = parseSvg(svg).children.find(c => c.attrs.id === LEGENDS_GROUP_ID)
  for (const group of legends?.children ?? []) {
    const path = descendants(group).find(n => n.attrs.id === id)
    if (!path) continue
    const box = elementBox(path, parseTransform(group.attrs.transform))
    if (!box) throw new Error(`${id} has no geometry`)
    return { path, box }
  }
  throw new Error(`${id} not exported`)
}

describe('sub-legends in the export', () => {
  it('outlines each key\'s sub-legend in its slot, against the bottom-right corner', () => {
    const data = input({ language: null, subLegend: 'std-ja-kana' })
    expect(fontsNeeded(data)).toContainEqual({ family: 'Noto Sans JP', weight: 600, style: 'normal' })
    expect(shapingNeeded(data)).toBe(false)
    const svg = exportTemplateSvg(data)
    const placement = placeOnTemplate(data.design, data.template, slotMap).find(p => p.key.id === KEY_A)
    if (!placement) throw new Error('A not placed')
    const { path, box } = exportedBox(svg, subLegendId(KEY_A))
    expect(path.tag).toBe('path')
    const slot = placement.slot.box
    expect(contains(grow(slot, placement.slot.strokeWidth / 2), centreOf(box).x, centreOf(box).y)).toBe(true)
    // In the right half and the lower half of the slot.
    expect(centreOf(box).x).toBeGreaterThan(centreOf(slot).x)
    expect(centreOf(box).y).toBeGreaterThan(centreOf(slot).y)
    // The main legend is still there, unchanged.
    expect(exportedBox(svg, 'svg-text-31').path.tag).toBe('path')
  })

  it('applies a sub-legend\'s own edits', () => {
    const plain = exportedBox(exportTemplateSvg(input({ language: null, subLegend: 'std-ja-kana' })), subLegendId(KEY_A)).box
    const moved = exportedBox(exportTemplateSvg(input({ language: null, subLegend: 'std-ja-kana' }, { [subLegendId(KEY_A)]: { dx: -5, fill: '#ff0000' } })), subLegendId(KEY_A))
    expect(moved.box.x).toBeCloseTo(plain.x - 5, 3)
    expect(moved.path.attrs.fill).toBe('#ff0000')
  })

  it('needs the text shaper for Devanagari, refuses without it, and outlines it with it', async () => {
    const data = input({ language: null, subLegend: 'hi-t-k0-windows' })
    expect(shapingNeeded(data)).toBe(true)
    expect(fontsNeeded(data)).toContainEqual({ family: 'Noto Sans Devanagari', weight: 600, style: 'normal' })
    if (!shaperReady()) {
      expect(() => exportTemplateSvg(data)).toThrow(ExportError)
      expect(() => exportTemplateSvg(data)).toThrow('the text shaper is not loaded')
    }
    await ensureShaper()
    const svg = exportTemplateSvg(data)
    const { box } = exportedBox(svg, subLegendId(KEY_A))
    expect(box.w).toBeGreaterThan(3)
    expect(svg).not.toContain('<text')
  })
})

describe('a language in the export', () => {
  it('outlines the language\'s characters on the keys, in the script\'s font', async () => {
    await ensureShaper()
    const data = input({ language: 'hi-t-k0-windows', subLegend: null })
    expect(fontsNeeded(data)).toEqual(expect.arrayContaining([{ family: 'Noto Sans Devanagari', weight: 600, style: 'normal' }]))
    const svg = exportTemplateSvg(data)
    const english = exportedBox(exportTemplateSvg(input({ language: null, subLegend: null })), 'svg-text-31').box
    const hindi = exportedBox(svg, 'svg-text-31').box
    // Two lines (ओ over ◌ो) instead of one "A": taller, from the same top-left area.
    expect(hindi.h).toBeGreaterThan(english.h * 1.5)
    expect(Math.abs(hindi.x - english.x)).toBeLessThan(4)
  })

  it('refuses a character the chosen font has no glyph for, naming it', () => {
    const data = input({ language: 'hi-t-k0-windows', subLegend: null }, { 'svg-text-31': { fontFamily: 'Inter' } })
    expect(() => exportTemplateSvg(data)).toThrow('has no glyph for')
  })
})
