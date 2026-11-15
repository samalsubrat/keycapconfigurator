import { describe, expect, it } from 'vitest'
import { getLoadedFont } from '@/lib/fonts/font-store'
import { FIXTURE } from '@/test/fixture-font'
import { loadDesignModel } from '@/test/fixtures'
import { legendRuns, outlineRuns, pathBoxOf } from './legend-outline'

const design = loadDesignModel()
const legendNamed = (text: string) => {
  const legend = design.legends.find(l => l.text === text)
  if (!legend) throw new Error(`fixture: no legend "${text}"`)
  return legend
}

describe('kerned legends split into tspans', () => {
  it('marks the pieces of a kerned word as continuing their line', () => {
    // The file writes "Scroll" as "Sc" "r" "oll", each at an absolute x.
    const scroll = legendNamed('Scroll')
    expect(scroll.spans.map(s => [s.text, s.flows])).toEqual([['Sc', false], ['r', true], ['oll', true]])
    expect(legendNamed('Control').spans.map(s => s.flows)).toEqual([false, true, true])
  })

  it('keeps the lines of a two-line legend at their own positions', () => {
    const tilde = legendNamed('~`')
    expect(tilde.spans.map(s => s.flows)).toEqual([false, false])
  })

  it('outlines a kerned word without gaps or overlaps at any size', () => {
    const font = getLoadedFont('Inter', 600, 'normal')
    if (!font) throw new Error('fixture font missing')
    const scroll = legendNamed('Scroll')
    const [sc, r] = scroll.spans
    const size = 20   // twice the file's 10px: the file's absolute x values would overlap here
    const box = pathBoxOf(outlineRuns(font, legendRuns(scroll, undefined), size))
    if (!box) throw new Error('nothing drawn')
    const em = size / FIXTURE.unitsPerEm
    const advance = FIXTURE.advance * em
    // "Sc" (2 glyphs) + "r" (1 glyph, its letter spacing) + "oll" (3 glyphs), measured on the ink.
    const end = 2 * advance + (advance + r.letterSpacing * size) + 2 * advance + FIXTURE.inkRight * em
    expect(sc.letterSpacing).toBe(0)
    expect(r.letterSpacing).toBeCloseTo(-0.02, 6)
    expect(box.x).toBeCloseTo(FIXTURE.inkLeft * em, 3)
    expect(box.x + box.w).toBeCloseTo(end, 3)
  })
})
