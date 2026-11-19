import { describe, expect, it } from 'vitest'
import { keyFill } from '@/lib/selection'
import { createEditorStore } from '@/store/editor-store'
import { loadDesignModel } from '@/test/fixtures'
import { composeDesign } from '@/lib/layers'
import {
  applyColorway, bestInk, blend, COLORWAYS, contrastRatio, luminance, MIN_LEGEND_CONTRAST, shuffleColorway, type Colorway,
} from './colorways'

const artwork = loadDesignModel()
const HEX = /^#[0-9a-f]{6}$/

function readable(colorway: Colorway): boolean {
  return (Object.keys(colorway.caps) as (keyof Colorway['caps'])[])
    .every(group => contrastRatio(colorway.legends[group], colorway.caps[group]) >= MIN_LEGEND_CONTRAST)
}

describe('colour arithmetic', () => {
  it('computes WCAG luminance and contrast', () => {
    expect(luminance('#ffffff')).toBeCloseTo(1, 5)
    expect(luminance('#000000')).toBe(0)
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 5)
    expect(contrastRatio('#777777', '#777777')).toBe(1)
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2)
  })

  it('blends a colour over another, and picks the ink that reads best', () => {
    expect(blend('#ffffff', '#000000', 0.5)).toBe('#808080')
    expect(blend('#ff0000', '#0000ff', 1)).toBe('#ff0000')
    expect(bestInk('#202020', ['#000000', '#ffffff'])).toBe('#ffffff')
    expect(bestInk('#f0f0f0', ['#000000', '#ffffff'])).toBe('#000000')
  })
})

describe('colorways', () => {
  it('are all readable: every legend colour reaches 4.5:1 on its cap', () => {
    expect(COLORWAYS.length).toBeGreaterThanOrEqual(8)
    expect(new Set(COLORWAYS.map(c => c.id)).size).toBe(COLORWAYS.length)
    for (const colorway of COLORWAYS) {
      expect(readable(colorway), colorway.name).toBe(true)
      for (const colour of [...Object.values(colorway.caps), ...Object.values(colorway.legends)]) expect(colour).toMatch(HEX)
    }
  })

  it('shuffle into new readable colorways, the same for the same seed', () => {
    const seen = new Set<string>()
    for (let seed = 1; seed <= 500; seed++) {
      const colorway = shuffleColorway(seed * 7919)
      expect(readable(colorway), `seed ${seed}`).toBe(true)
      for (const colour of [...Object.values(colorway.caps), ...Object.values(colorway.legends)]) expect(colour).toMatch(HEX)
      seen.add(colorway.caps.alphaColor)
    }
    expect(seen.size).toBeGreaterThan(400)
    expect(shuffleColorway(42)).toEqual(shuffleColorway(42))
  })

  it('apply the Key Colors and a readable colour to every legend and icon, as one undo step', () => {
    const store = createEditorStore()
    const midnight = COLORWAYS.find(c => c.id === 'midnight')
    if (!midnight) throw new Error('no Midnight')
    // A key with its own light cap colour, and a picture-free key with an opacity that must survive.
    store.getState().setOverride(['key-r4c02'], { fill: '#fafafa' })
    store.getState().setOverride(['svg-text-87'], { opacity: 50 })
    const before = store.getState().history.past.length
    const design = composeDesign(artwork, store.getState().layers, store.getState().keyboard)
    applyColorway(store, design, midnight)
    const state = store.getState()
    expect(state.history.past).toHaveLength(before + 1)
    expect(state.theme).toMatchObject(midnight.caps)
    expect(state.overrides['svg-text-87']).toMatchObject({ opacity: 50 })
    for (const key of design.keys) {
      const cap = keyFill(key, state.overrides, state.theme)
      for (const id of [...key.legendIds, ...key.icons.map(i => i.id)]) {
        const ink = state.overrides[id]?.fill
        expect(ink, id).toBeDefined()
        expect(contrastRatio(ink ?? '', cap), `${id} on ${key.id}`).toBeGreaterThanOrEqual(MIN_LEGEND_CONTRAST)
      }
    }
    // The light key keeps its cap; none of Midnight's light inks reads on it, so its legend is black.
    expect(state.overrides['key-r4c02'].fill).toBe('#fafafa')
    expect(state.overrides['svg-text-31'].fill).toBe('#000000')
    // Keys of a theme group take that group's ink.
    expect(state.overrides['svg-text-87'].fill).toBe(midnight.legends.accentColor)
    store.getState().undo()
    expect(store.getState().theme.alphaColor).toBe('#ffffff')
    expect(store.getState().overrides['svg-text-31']).toBeUndefined()
  })
})
