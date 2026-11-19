import { describe, expect, it } from 'vitest'
import { defaultTheme } from '@/app/types'
import { subLegendId } from '@/lib/keyboard/apply'
import { loadDesignModel } from '@/test/fixtures'
import { DESIGN_FILE_FORMAT, DESIGN_FILE_VERSION, parseDesign, serializeDesign, type SavedDesign } from './design-file'

const artwork = loadDesignModel()
const KEY_A = 'key-r4c02'
const KEY_ESC = 'key-r1c01'

const sample: SavedDesign = {
  name: 'Hindi',
  theme: { ...defaultTheme },
  overrides: {
    'svg-text-31': { fill: '#ff0000' },
    [subLegendId(KEY_A)]: { dx: -2, fontSize: 9, fontFamily: 'Noto Sans Devanagari' },
  },
  layers: { 'key-r4c03': { removed: [subLegendId('key-r4c03')] } },
  keyboard: { language: 'de-t-k0-chromeos', subLegend: 'hi-t-k0-windows' },
  profile: 'cherry',
  boardPicture: null,
  fonts: [],
}

const fileWith = (patch: Record<string, unknown>): string =>
  JSON.stringify({ ...JSON.parse(serializeDesign(sample)), ...patch })

describe('design files with a language and sub-legends', () => {
  it('round-trips the Language and Sub-legend settings, sub-legend edits and deletions', () => {
    expect(DESIGN_FILE_VERSION).toBe(5)
    expect(JSON.parse(serializeDesign(sample)).keyboard).toEqual(sample.keyboard)
    expect(parseDesign(serializeDesign(sample), artwork)).toEqual({ ok: true, design: sample, droppedIds: [] })
  })

  it('opens a version 2 file with the artwork\'s own legends and no sub-legends', () => {
    const v2 = JSON.stringify({ format: DESIGN_FILE_FORMAT, version: 2, name: 'Old', theme: defaultTheme, overrides: {}, layers: {} })
    const result = parseDesign(v2, artwork)
    expect(result.ok && result.design.keyboard).toEqual({ language: null, subLegend: null })
  })

  it('keeps a sub-legend\'s edits while sub-legends are off, so switching them back on finds them', () => {
    const off = fileWith({ keyboard: { language: null, subLegend: null } })
    const result = parseDesign(off, artwork)
    expect(result.ok && result.design.overrides[subLegendId(KEY_A)]).toEqual({ dx: -2, fontSize: 9, fontFamily: 'Noto Sans Devanagari' })
  })

  it('switches off, and lists, a layout this version does not have', () => {
    const result = parseDesign(fileWith({ keyboard: { language: 'xx-t-k0-gone', subLegend: 'hi-t-k0-windows' } }), artwork)
    expect(result).toEqual({
      ok: true,
      design: { ...sample, keyboard: { language: null, subLegend: 'hi-t-k0-windows' } },
      droppedIds: ['xx-t-k0-gone'],
    })
  })

  it('leaves out edits for the sub-legend of a key that types no character', () => {
    const result = parseDesign(fileWith({ overrides: { ...sample.overrides, [subLegendId(KEY_ESC)]: { dx: 1 } } }), artwork)
    expect(result.ok && result.droppedIds).toEqual([subLegendId(KEY_ESC)])
  })

  it.each([
    ['settings that are not an object', fileWith({ keyboard: 'hindi' }), '"keyboard" must be an object'],
    ['a version 3 file without settings', fileWith({ keyboard: undefined }), '"keyboard" must be an object'],
    ['a version 2 file with settings', fileWith({ version: 2 }), 'unknown field "keyboard"'],
    ['an unknown setting', fileWith({ keyboard: { language: null, subLegend: null, profile: 'OEM' } }), 'unknown field "profile"'],
    ['a layout that is not an id', fileWith({ keyboard: { language: 5, subLegend: null } }), 'keyboard.language must be a layout id or null'],
    ['an empty layout id', fileWith({ keyboard: { language: null, subLegend: '' } }), 'keyboard.subLegend must be a layout id or null'],
    ['a missing setting', fileWith({ keyboard: { language: null } }), 'keyboard.subLegend must be a layout id or null'],
    ['a sub-legend edit that does not apply to text', fileWith({ overrides: { [subLegendId(KEY_A)]: { icon: 'star' } } }), 'does not apply to a legend'],
  ])('refuses %s as a whole', (_case, text, message) => {
    const result = parseDesign(text, artwork)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain(message)
  })
})
