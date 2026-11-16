import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Font } from 'opentype.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { defaultTheme } from '@/app/types'
import { applyKeyboard, subLegendId } from '@/lib/keyboard/apply'
import { groupArtwork, measureGroups } from '@/lib/legend-geometry'
import { loadDesignModel } from '@/test/fixtures'
import { addFontBytes, getLoadedFont } from './font-store'
import { legendRuns, outlineRuns, pathBoxOf, missingGlyphs } from './legend-outline'
import { ensureShaper, HARFBUZZ_URL, needsShaping, shaperReady, shapeText } from './shaping'

const read = (path: string): ArrayBuffer => {
  const bytes = readFileSync(resolve(process.cwd(), path))
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
}
const DEVANAGARI = 'src/test/fonts/NotoSansDevanagari-SemiBold.ttf'
let deva: Font

describe('before the shaper loads', () => {
  it('is not ready, and measuring Devanagari text waits for it', () => {
    expect(shaperReady()).toBe(false)
    // Registered like any font: as an upload, under its own family name.
    const font = addFontBytes(read(DEVANAGARI), 'NotoSansDevanagari-SemiBold.ttf')
    expect(font).toMatchObject({ family: 'Noto Sans Devanagari', weight: 600, style: 'normal' })
    const model = applyKeyboard(loadDesignModel(), { language: null, subLegend: 'hi-t-k0-windows' })
    const legend = model.legendById.get(subLegendId('key-r4c02'))
    if (!legend) throw new Error('no sub-legend')
    expect(measureGroups(groupArtwork(model, [legend], []), {}, defaultTheme, getLoadedFont)).toEqual({ ok: false, reason: 'loading' })
  })
})

describe('shaping', () => {
  beforeAll(async () => {
    await ensureShaper()
    const font = getLoadedFont('Noto Sans Devanagari', 600, 'normal')
    if (!font) throw new Error('Devanagari font not loaded')
    deva = font
  })

  it('knows which text needs it', () => {
    for (const text of ['क्ष', '◌ौ', 'لا', 'ก่', 'é́', 'a‍b']) expect(needsShaping(text), text).toBe(true)
    for (const text of ['A', 'Ф', 'ち', 'ㅁ', 'ㄅ', '日', '!1', '']) expect(needsShaping(text), text).toBe(false)
  })

  it('draws a conjunct as the font\'s one glyph, as the browser does', () => {
    const conjunct = shapeText(deva, 'क्ष', 0, 0, 100)
    const separate = deva.getAdvanceWidth('क्ष', 100)
    // HarfBuzz: one glyph 766 units wide; drawn letter by letter it would be three.
    expect(conjunct.advance).toBeCloseTo(76.6, 1)
    expect(conjunct.advance).toBeLessThan(separate)
    expect(pathBoxOf(conjunct.path)?.w).toBeLessThan(80)
  })

  it('puts a vowel sign that comes first before its dotted circle', () => {
    const shaped = shapeText(deva, '◌ि', 0, 0, 100)
    const sign = deva.glyphs.get(deva.charToGlyphIndex('ि'))
    const circle = deva.glyphs.get(deva.charToGlyphIndex('◌'))
    // The sign is drawn first, at 0, then the circle after the sign's advance; typed order is the other way.
    const signAdvance = ((sign.advanceWidth ?? 0) / deva.unitsPerEm) * 100
    const expected = sign.getPath(0, 0, 100)
    expected.extend(circle.getPath(signAdvance, 0, 100))
    const box = pathBoxOf(shaped.path), want = pathBoxOf(expected)
    if (!box || !want) throw new Error('nothing drawn')
    expect(box.x).toBeCloseTo(want.x, 1)
    expect(box.w).toBeCloseTo(want.w, 1)
    expect(shaped.advance).toBeCloseTo(signAdvance + ((circle.advanceWidth ?? 0) / deva.unitsPerEm) * 100, 3)
  })

  it('outlines a legend\'s runs with shaping where they need it, ending at x when anchored there', () => {
    const atZero = shapeText(deva, 'क्ष', 0, 0, 100)
    const zeroBox = pathBoxOf(atZero.path)
    const box = pathBoxOf(outlineRuns(deva, [{ text: 'क्ष', x: 50, y: 0, letterSpacing: 0, anchor: 'end' }], 100))
    if (!box || !zeroBox) throw new Error('nothing drawn')
    // Its advance ends at 50: the same outline, moved left by its advance.
    expect(box.x).toBeCloseTo(zeroBox.x + 50 - atZero.advance, 3)
    expect(box.w).toBeCloseTo(zeroBox.w, 3)
    expect(missingGlyphs(deva, [{ text: 'क्ष‍', x: 0, y: 0, letterSpacing: 0 }])).toEqual([])
  })

  it('measures a Devanagari sub-legend once the shaper is ready, against the key\'s right edge', () => {
    const model = applyKeyboard(loadDesignModel(), { language: null, subLegend: 'hi-t-k0-windows' })
    const legend = model.legendById.get(subLegendId('key-r4c02'))
    const key = model.keyById.get('key-r4c02')
    if (!legend || !key) throw new Error('no sub-legend')
    const measured = measureGroups(groupArtwork(model, [legend], []), {}, defaultTheme, getLoadedFont)
    if (!measured.ok) throw new Error(`not measured: ${measured.reason}`)
    const box = measured.groups[0].box
    // The text ends at the anchor (13 units in from the right edge), give or take the last glyph's side bearing.
    expect(Math.abs(box.x + box.w - legend.anchor.x)).toBeLessThan(1)
    expect(box.y + box.h).toBeLessThan(key.box.y + key.box.h)
    expect(legendRuns(legend, undefined).every(run => run.anchor === 'end')).toBe(true)
  })
})

describe('the browser copy of HarfBuzz', () => {
  it('is served from public/vendor, identical to the installed package', () => {
    expect(HARFBUZZ_URL).toBe('/vendor/harfbuzzjs/index.mjs')
    for (const file of ['index.mjs', 'harfbuzz.js', 'harfbuzz.wasm']) {
      const served = readFileSync(resolve(process.cwd(), 'public/vendor/harfbuzzjs', file))
      const installed = readFileSync(resolve(process.cwd(), 'node_modules/harfbuzzjs/dist', file))
      expect(served.equals(installed), `${file}: copy node_modules/harfbuzzjs/dist/${file} to public/vendor/harfbuzzjs/`).toBe(true)
    }
  })
})
