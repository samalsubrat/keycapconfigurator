import { describe, expect, it } from 'vitest'
import { defaultTheme } from '@/app/types'
import { loadDesignModel } from '@/test/fixtures'
import {
  DESIGN_FILE_FORMAT, DESIGN_FILE_VERSION, designFileName, elementKindOf, parseDesign, serializeDesign,
  type SavedDesign,
} from './design-file'

const artwork = loadDesignModel()
const kindOf = elementKindOf(artwork)
const ICON = 'key-r4c01-icon1'      // Caps Lock icon
const LEGEND = 'svg-text-31'        // "A"
const KEY = 'key-r1c01'             // Esc

const sample: SavedDesign = {
  name: 'Ocean',
  theme: { ...defaultTheme, accentColor: '#1188aa' },
  overrides: {
    [LEGEND]: { text: 'Ä', fill: '#ff0000', fontSize: 14, dx: 1.5, rotation: 90, flipX: true, fontStyle: 'italic' },
    [KEY]: { fill: '#123456' },
    [ICON]: { scaleX: 2, scaleY: 2, opacity: 50, icon: 'arrow-big-up' },
  },
  layers: {},
  keyboard: { language: null, subLegend: null },
  profile: 'cherry',
  boardPicture: null,
  fonts: [],
}

/** A file with one top-level field replaced. */
const fileWith = (patch: Record<string, unknown>): string =>
  JSON.stringify({ ...JSON.parse(serializeDesign(sample)), ...patch })

describe('design file format', () => {
  it('round-trips a design', () => {
    const result = parseDesign(serializeDesign(sample), artwork)
    expect(result).toEqual({ ok: true, design: sample, droppedIds: [] })
  })

  it('writes its format and version', () => {
    expect(JSON.parse(serializeDesign(sample))).toMatchObject({ format: DESIGN_FILE_FORMAT, version: DESIGN_FILE_VERSION })
  })

  it('identifies the elements of the artwork', () => {
    expect([kindOf(KEY), kindOf(LEGEND), kindOf(ICON), kindOf('svg-text-9999')]).toEqual(['key', 'legend', 'icon', null])
  })

  it('leaves out, and lists, overrides for elements the artwork does not have', () => {
    const result = parseDesign(fileWith({ overrides: { ...sample.overrides, 'svg-text-9999': { text: 'x' } } }), artwork)
    expect(result).toEqual({ ok: true, design: sample, droppedIds: ['svg-text-9999'] })
  })

  it.each([
    ['not JSON', '{', 'not valid JSON'],
    ['another kind of file', JSON.stringify({ hello: 1 }), 'not a keycap design'],
    ['a missing version', fileWith({ version: undefined }), 'no valid version'],
    ['a newer version', fileWith({ version: DESIGN_FILE_VERSION + 1 }), 'newer version'],
    ['an unknown top-level field', fileWith({ extra: true }), 'unknown field "extra"'],
    ['a missing theme colour', fileWith({ theme: { ...defaultTheme, accentColor: undefined } }), 'theme.accentColor'],
    ['an invalid theme colour', fileWith({ theme: { ...defaultTheme, navColor: 'red' } }), 'theme.navColor'],
    ['an unknown theme field', fileWith({ theme: { ...defaultTheme, glow: 1 } }), 'unknown field "glow"'],
    ['an invalid override value', fileWith({ overrides: { [LEGEND]: { fontSize: -3 } } }), `overrides["${LEGEND}"].fontSize is invalid`],
    ['an unknown override field', fileWith({ overrides: { [LEGEND]: { blur: 2 } } }), 'unknown field "blur"'],
    ['a field that does not apply to a key', fileWith({ overrides: { [KEY]: { text: 'x' } } }), 'does not apply to a key'],
    ['a field that does not apply to an icon', fileWith({ overrides: { [ICON]: { fontSize: 12 } } }), 'does not apply to an icon'],
    ['a non-text name', fileWith({ name: 5 }), '"name" must be text'],
    ['an icon lucide does not have', fileWith({ overrides: { [ICON]: { icon: 'no-such-icon' } } }), `overrides["${ICON}"].icon is invalid`],
    ['an icon on a legend', fileWith({ overrides: { [LEGEND]: { icon: 'arrow-right' } } }), 'does not apply to a legend'],
    ['an icon on a key', fileWith({ overrides: { [KEY]: { icon: 'arrow-right' } } }), 'does not apply to a key'],
  ])('refuses %s as a whole', (_case, text, message) => {
    const result = parseDesign(text, artwork)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain(message)
  })

  it('drops empty override objects', () => {
    const result = parseDesign(fileWith({ overrides: { [LEGEND]: {} } }), artwork)
    expect(result.ok && result.design.overrides).toEqual({})
  })

  it('names the file after the design', () => {
    expect(designFileName('My Ocean Board!')).toBe('my-ocean-board.json')
    expect(designFileName('  ')).toBe('keycap-design.json')
    expect(designFileName('Ä')).toBe('keycap-design.json')
  })
})
