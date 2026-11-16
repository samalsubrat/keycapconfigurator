import { describe, expect, it } from 'vitest'
import { ALIGN_INSET } from '@/lib/legend-geometry'
import { composeDesign, removeLayers } from '@/lib/layers'
import { buildDesignLayers, partId, type DesignLegend, type DesignModel } from '@/lib/svg/design-model'
import { createEditorStore } from '@/store/editor-store'
import { loadDesignModel } from '@/test/fixtures'
import {
  applyKeyboard, DEFAULT_KEYBOARD, keyOfSubLegend, LINE_GAP_EM, printedChar, printedLines, SUB_LEGEND_INSET, SUB_LEGEND_SIZE, subLegendId,
  type KeyboardSettings,
} from './apply'

const artwork = loadDesignModel()

const KEY_A = 'key-r4c02'        // C01, svg-text-31 "A"
const KEY_Y = 'key-r3c07'        // D06 "Y"
const KEY_1 = 'key-r2c02'        // E01, one legend with two lines "!" / "1"
const KEY_3 = 'key-r2c04'        // E03 "#" / "3"
const KEY_BRACE = 'key-r3c12'    // D11, two legends "{" and "["
const KEY_ESC = 'key-r1c01'      // not a character key
const KEY_SPACE = 'key-r6c04'

const HINDI = 'hi-t-k0-windows'
const GERMAN = 'de-t-k0-chromeos'
const RUSSIAN = 'ru-t-k0-chromeos'
const KANA = 'std-ja-kana'

const settings = (language: string | null, subLegend: string | null = null): KeyboardSettings => ({ language, subLegend })

function legendsOf(model: DesignModel, keyId: string): DesignLegend[] {
  const key = model.keyById.get(keyId)
  if (!key) throw new Error(`no key ${keyId}`)
  return key.legendIds.flatMap(id => model.legendById.get(id) ?? [])
}
/** The lines a key prints, top to bottom (main legends only). */
const mainLines = (model: DesignModel, keyId: string): string[] =>
  legendsOf(model, keyId).filter(l => l.role !== 'sub')
    .flatMap(l => l.spans.map(s => ({ t: s.text, y: l.anchor.y + s.y })))
    .sort((a, b) => a.y - b.y).map(s => s.t)
const sub = (model: DesignModel, keyId: string): DesignLegend | undefined => model.legendById.get(subLegendId(keyId))

describe('printed characters', () => {
  it('shows a lone combining mark on a dotted circle, and trims', () => {
    expect(printedChar('ौ')).toBe('◌ौ')
    expect(printedChar(' ̉')).toBe('◌̉')
    expect(printedChar('‍්')).toBe('◌‍්')
    expect(printedChar(' a ')).toBe('a')
    expect(printedChar('  ')).toBe('')
    expect(printedChar('क्ष')).toBe('क्ष')
  })

  it('prints a capital alone, two different characters as two lines, one character on its own', () => {
    expect(printedLines({ base: 'a', shift: 'A' })).toEqual({ top: 'A', bottom: '' })
    expect(printedLines({ base: 'ф', shift: 'Ф' })).toEqual({ top: 'Ф', bottom: '' })
    expect(printedLines({ base: '1', shift: '!' })).toEqual({ top: '!', bottom: '1' })
    expect(printedLines({ base: 'ौ', shift: 'औ' })).toEqual({ top: 'औ', bottom: '◌ौ' })
    expect(printedLines({ base: 'ち', shift: '' })).toEqual({ top: '', bottom: 'ち' })
    expect(printedLines({ base: '', shift: '」' })).toEqual({ top: '」', bottom: '' })
    expect(printedLines({ base: 'x', shift: 'x' })).toEqual({ top: '', bottom: 'x' })
    expect(printedLines({ base: '', shift: '' })).toBeNull()
  })
})

describe('Language', () => {
  it('leaves the artwork as it is by default', () => {
    expect(applyKeyboard(artwork, DEFAULT_KEYBOARD)).toBe(artwork)
    expect(applyKeyboard(artwork, settings('no-such-layout', 'neither'))).toBe(artwork)
  })

  it('prints a language\'s characters in place of the US ones, in the same places', () => {
    const german = applyKeyboard(artwork, settings(GERMAN))
    expect(mainLines(german, KEY_Y)).toEqual(['Z'])
    expect(mainLines(german, KEY_3)).toEqual(['§', '3'])
    // A two-legend key keeps its two legends: Ü on the upper one, nothing on the lower.
    expect(mainLines(german, KEY_BRACE)).toEqual(['Ü'])
    expect(legendsOf(german, KEY_BRACE).map(l => l.text)).toEqual(['Ü', ''])
    // Same ids and positions as the artwork's legends.
    const before = legendsOf(artwork, KEY_3)[0], after = legendsOf(german, KEY_3)[0]
    expect(after.id).toBe(before.id)
    expect(after.anchor).toEqual(before.anchor)
    expect(after.spans.map(s => s.y)).toEqual(before.spans.map(s => s.y))
    // Keys that type no character are untouched, and Latin text keeps the theme font.
    expect(german.keyById.get(KEY_ESC)).toBe(artwork.keyById.get(KEY_ESC))
    expect(after.font).toBeUndefined()
  })

  it('prints a script\'s two characters on a letter key as two lines, in the script\'s font', () => {
    const hindi = applyKeyboard(artwork, settings(HINDI))
    const legend = legendsOf(hindi, KEY_A)[0]
    expect(mainLines(hindi, KEY_A)).toEqual(['ओ', '◌ो'])
    expect(legend.spans[1].y - legend.spans[0].y).toBeCloseTo((legend.fontSize ?? 0) * LINE_GAP_EM, 3)
    expect(legend.font?.family).toBe('Noto Sans Devanagari')
    expect(legend.text).toBe('ओ◌ो')
    // The rendered tspans are the same as the spans.
    expect(legend.node.children.map(c => [c.text, Number(c.attrs.y)])).toEqual(legend.spans.map(s => [s.text, s.y]))
    expect(hindi.keyById.get(KEY_A)?.name).toBe('ओ◌ो')
    expect(mainLines(hindi, KEY_1)).toEqual(['ऍ', '1'])
  })

  it('is the same model for the same settings', () => {
    expect(applyKeyboard(artwork, settings(HINDI))).toBe(applyKeyboard(artwork, settings(HINDI)))
    expect(applyKeyboard(artwork, settings(HINDI))).not.toBe(applyKeyboard(artwork, settings(GERMAN)))
  })
})

describe('Sub-legend', () => {
  it('puts a sub-legend against the bottom-right corner of every character key', () => {
    const model = applyKeyboard(artwork, settings(null, HINDI))
    const key = model.keyById.get(KEY_A)
    const legend = sub(model, KEY_A)
    if (!key || !legend) throw new Error('no sub-legend on A')
    expect(legend).toMatchObject({ role: 'sub', textAnchor: 'end', fontSize: SUB_LEGEND_SIZE, keyId: KEY_A, className: '' })
    // Devanagari vowel signs hang below the baseline, so it sits 0.3 em higher than Latin would.
    expect(legend.anchor.x).toBe(key.box.x + key.box.w - ALIGN_INSET.x)
    expect(legend.anchor.y).toBeCloseTo(key.box.y + key.box.h - SUB_LEGEND_INSET.bottom - 0.3 * SUB_LEGEND_SIZE, 3)
    expect(legend.font?.family).toBe('Noto Sans Devanagari')
    // Shifted above unshifted, the last line on the anchor.
    expect(legend.spans.map(s => [s.text, s.y])).toEqual([['ओ', -SUB_LEGEND_SIZE * LINE_GAP_EM], ['◌ो', 0]])
    expect(key.legendIds).toEqual(['svg-text-31', subLegendId(KEY_A)])
    expect(key.parts.map(partId)).toEqual([subLegendId(KEY_A), 'svg-text-31'])
    // The main legend and the key's name are unchanged.
    expect(mainLines(model, KEY_A)).toEqual(['A'])
    expect(key.name).toBe('A')
    expect(keyOfSubLegend(subLegendId(KEY_A))).toBe(KEY_A)
    expect(keyOfSubLegend(`${KEY_ESC}-sub`)).toBeNull()
  })

  it('leaves out what the key already prints, and keys that type nothing', () => {
    const hindi = applyKeyboard(artwork, settings(null, HINDI))
    // "1" is on the key already; only the shifted ऍ is new.
    expect(sub(hindi, KEY_1)?.spans.map(s => s.text)).toEqual(['ऍ'])
    expect(sub(hindi, KEY_ESC)).toBeUndefined()
    expect(sub(hindi, KEY_SPACE)).toBeUndefined()
    // A layout that types what the US one does adds nothing anywhere.
    const same = applyKeyboard(artwork, settings(null, 'zh-t-k0-windows'))
    expect(same.legends.filter(l => l.role === 'sub')).toEqual([])
  })

  it('keeps sub-legends inside the printable area of the R1-R2 slots (10.5 units above the key\'s bottom)', () => {
    for (const id of ['hi-t-k0-windows', 'std-ja-kana', RUSSIAN, 'th-t-k0-windows', 'ar-t-k0-windows']) {
      const model = applyKeyboard(artwork, settings(null, id))
      const legend = sub(model, KEY_A)
      const key = model.keyById.get(KEY_A)
      if (!legend || !key) throw new Error(`${id}: no sub-legend on A`)
      expect(key.box.y + key.box.h - legend.anchor.y, id).toBeGreaterThanOrEqual(SUB_LEGEND_INSET.bottom)
    }
    // Latin, Cyrillic and Greek capitals stand on the baseline.
    const russian = sub(applyKeyboard(artwork, settings(null, RUSSIAN)), KEY_A)
    const key = artwork.keyById.get(KEY_A)
    expect(key && russian && key.box.y + key.box.h - russian.anchor.y).toBeCloseTo(SUB_LEGEND_INSET.bottom, 3)
  })

  it('prints a dead-key accent of a Latin layout as the accent itself', () => {
    expect(printedChar('́')).toBe('´')
    expect(printedChar('̂')).toBe('^')
    expect(printedChar('̈')).toBe('¨')
    // A German key: ^ and ° (CLDR stores the dead ^ as a combining mark).
    const german = applyKeyboard(artwork, settings(GERMAN))
    expect(mainLines(german, 'key-r2c01').join('')).not.toContain('◌')
  })

  it('prints capitals alone, kana and Hangul on their keys', () => {
    expect(sub(applyKeyboard(artwork, settings(null, RUSSIAN)), KEY_A)?.text).toBe('Ф')
    const kana = applyKeyboard(artwork, settings(null, KANA))
    expect(sub(kana, KEY_A)?.text).toBe('ち')
    expect(sub(kana, KEY_3)?.spans.map(s => s.text)).toEqual(['ぁ', 'あ'])
    expect(sub(kana, KEY_A)?.font?.family).toBe('Noto Sans JP')
    expect(sub(applyKeyboard(artwork, settings(null, 'std-ko-dubeolsik')), KEY_A)?.text).toBe('ㅁ')
  })

  it('compares with the language\'s characters when both are set', () => {
    // Hindi on the keys and Hindi sub-legends: nothing new to print.
    expect(applyKeyboard(artwork, settings(HINDI, HINDI)).legends.filter(l => l.role === 'sub')).toEqual([])
    // English sub-legends under Hindi: the Latin letter of each key.
    expect(sub(applyKeyboard(artwork, settings(HINDI, 'en-t-k0-chromeos')), KEY_A)?.text).toBe('A')
  })

  it('names the sub-legend in the Layers panel', () => {
    const model = applyKeyboard(artwork, settings(null, KANA))
    const row = buildDesignLayers(model).flatMap(r => r.children ?? []).find(k => k.id === KEY_A)
    expect(row?.children?.map(c => c.name)).toEqual(['A', 'ち · sub-legend'])
  })

  it('can be deleted, moved and restyled like any legend, and stays deleted across sub-legend sets', () => {
    const store = createEditorStore()
    store.getState().setKeyboard({ subLegend: KANA })
    const design = () => composeDesign(artwork, store.getState().layers, store.getState().keyboard)
    expect(removeLayers(store, design(), [subLegendId(KEY_A)])).toBe(true)
    expect(store.getState().layers).toEqual({ [KEY_A]: { removed: [subLegendId(KEY_A)] } })
    expect(design().legendById.has(subLegendId(KEY_A))).toBe(false)
    expect(design().legendById.has(subLegendId(KEY_Y))).toBe(true)
    store.getState().setKeyboard({ subLegend: HINDI })
    expect(design().legendById.has(subLegendId(KEY_A))).toBe(false)
    expect(design().legendById.has(subLegendId(KEY_Y))).toBe(true)
  })

  it('is one undo step to change, and is part of the document', () => {
    const store = createEditorStore()
    store.getState().setKeyboard({ language: HINDI })
    store.getState().setKeyboard({ subLegend: KANA })
    expect(store.getState().keyboard).toEqual({ language: HINDI, subLegend: KANA })
    expect(store.getState().history.past).toHaveLength(2)
    store.getState().undo()
    expect(store.getState().keyboard).toEqual({ language: HINDI, subLegend: null })
    store.getState().undo()
    expect(store.getState().keyboard).toEqual(DEFAULT_KEYBOARD)
  })
})
