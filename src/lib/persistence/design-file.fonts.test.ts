import { describe, expect, it } from 'vitest'
import { defaultTheme } from '@/app/types'
import { bytesToBase64 } from '@/lib/base64'
import { addFontBytes, addSavedFonts, fontStore, getLoadedFont, MAX_SAVED_FONTS, type SavedFont } from '@/lib/fonts/font-store'
import { createEditorStore } from '@/store/editor-store'
import { buildFixtureFont } from '@/test/fixture-font'
import { loadDesignModel } from '@/test/fixtures'
import { AUTOSAVE_KEY, restoreAutosave, type DesignStorage } from './autosave'
import { familiesUsed, parseDesign, savedDesignOf, serializeDesign, type SavedDesign } from './design-file'
import { withoutPictures } from './share-link'

const artwork = loadDesignModel()

const fontFile = (family: string, weight = 400, style: 'normal' | 'italic' = 'normal'): SavedFont =>
  ({ family, weight, style, data: bytesToBase64(new Uint8Array(buildFixtureFont(family, weight, style))) })

const base: SavedDesign = {
  name: 'Branded',
  theme: defaultTheme,
  overrides: {},
  layers: {},
  keyboard: { language: null, subLegend: null },
  profile: 'cherry',
  boardPicture: null,
  fonts: [],
}

const fileWith = (patch: Record<string, unknown>): string => JSON.stringify({ ...JSON.parse(serializeDesign(base)), ...patch })
const errorOf = (text: string): string | null => {
  const result = parseDesign(text, artwork)
  return result.ok ? null : result.error
}

describe('uploaded fonts in design files', () => {
  it('saves the uploaded fonts of the families the design uses, every variant, and no others', () => {
    addFontBytes(buildFixtureFont('Brand Sans', 400, 'normal'), 'BrandSans-Regular.ttf')
    addFontBytes(buildFixtureFont('Brand Sans', 700, 'italic'), 'BrandSans-BoldItalic.ttf')
    addFontBytes(buildFixtureFont('Unused Mono', 400, 'normal'), 'UnusedMono.ttf')
    const store = createEditorStore()
    expect(savedDesignOf(store.getState()).fonts).toEqual([])

    store.getState().setOverride(['svg-text-31'], { fontFamily: 'Brand Sans' })
    expect(familiesUsed(store.getState().theme, store.getState().overrides)).toEqual(new Set(['Inter', 'Brand Sans']))
    const saved = savedDesignOf(store.getState())
    expect(saved.fonts).toEqual([fontFile('Brand Sans', 400), fontFile('Brand Sans', 700, 'italic')])
    // Catalogue fonts (Inter here) are never saved: anyone can load them.
    expect(saved.fonts.some(f => f.family === 'Inter')).toBe(false)

    // The theme font counts too.
    store.getState().setOverride(['svg-text-31'], { fontFamily: undefined })
    store.getState().setTheme({ fontFamily: 'Unused Mono' })
    expect(savedDesignOf(store.getState()).fonts.map(f => f.family)).toEqual(['Unused Mono'])
  })

  it('round-trips them, checked against their own tables', () => {
    const design = { ...base, fonts: [fontFile('Round Trip'), fontFile('Round Trip', 700)] }
    expect(parseDesign(serializeDesign(design), artwork)).toEqual({ ok: true, design, droppedIds: [] })
  })

  it('opens a version 4 file with no fonts', () => {
    expect(parseDesign(fileWith({ version: 4, fonts: undefined }), artwork)).toEqual({ ok: true, design: base, droppedIds: [] })
  })

  it.each([
    ['a version 4 file with fonts', fileWith({ version: 4 }), 'unknown field "fonts"'],
    ['fonts that are not a list', fileWith({ fonts: {} }), '"fonts" must be a list'],
    ['too many fonts', fileWith({ fonts: Array.from({ length: MAX_SAVED_FONTS + 1 }, (_, i) => fontFile('Many', 100 + i)) }), '"fonts" must be a list'],
    ['an unknown font field', fileWith({ fonts: [{ ...fontFile('Odd'), url: 'x' }] }), 'fonts[0] has an unknown field "url"'],
    ['a font without data', fileWith({ fonts: [{ ...fontFile('Odd'), data: undefined }] }), 'fonts[0] is not a complete font'],
    ['a weight that is not one', fileWith({ fonts: [{ ...fontFile('Odd'), weight: 1001 }] }), 'fonts[0] is not a complete font'],
    ['data that is not base64', fileWith({ fonts: [{ ...fontFile('Odd'), data: 'not base64!' }] }), 'fonts[0].data is not base64'],
    ['data that is not a font', fileWith({ fonts: [{ ...fontFile('Odd'), data: btoa('hello, world') }] }), 'fonts[0] cannot be used'],
    ['a font that is another family', fileWith({ fonts: [{ ...fontFile('Real Name'), family: 'Claimed Name' }] }), 'is Real Name 400 normal, not Claimed Name 400 normal'],
    ['a font that is another weight', fileWith({ fonts: [{ ...fontFile('Weighty', 700), weight: 400 }] }), 'not Weighty 400 normal'],
    ['the same font twice', fileWith({ fonts: [fontFile('Twice'), fontFile('Twice')] }), 'fonts[1] is saved twice'],
  ])('refuses %s', (_name, text, message) => {
    expect(errorOf(text)).toContain(message)
  })

  it('makes the fonts of a restored design available before its legends draw', () => {
    expect(getLoadedFont('Restored Face', 400, 'normal')).toBeUndefined()
    const data = new Map<string, string>()
    const storage: DesignStorage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value) } }
    data.set(AUTOSAVE_KEY, serializeDesign({ ...base, theme: { ...defaultTheme, fontFamily: 'Restored Face' }, fonts: [fontFile('Restored Face')] }))
    const store = createEditorStore()
    expect(restoreAutosave(store, storage, artwork)).toEqual({ status: 'restored', droppedIds: [] })
    expect(getLoadedFont('Restored Face', 400, 'normal')).toBeDefined()
    expect(fontStore.getState().uploaded.find(e => e.family === 'Restored Face')?.variants).toEqual([{ weight: 400, style: 'normal' }])
    // Saving again writes the same font back.
    expect(savedDesignOf(store.getState()).fonts).toEqual([fontFile('Restored Face')])
  })

  it('adds a saved font only once', () => {
    addSavedFonts([fontFile('Only Once')])
    addSavedFonts([fontFile('Only Once')])
    expect(fontStore.getState().uploaded.filter(e => e.family === 'Only Once')).toHaveLength(1)
  })

  it('are left out of share links, and counted', () => {
    expect(withoutPictures({ ...base, fonts: [fontFile('Linked'), fontFile('Linked', 700)] })).toMatchObject({ design: { fonts: [] }, fonts: 2, pictures: 0 })
  })
})
