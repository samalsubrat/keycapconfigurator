import { Path, type Font } from 'opentype.js'
import type { ElementStyleOverride, SVGTheme } from '@/app/types'
import type { DesignLegend } from '@/lib/svg/design-model'
import type { Box } from '@/lib/svg/geometry'
import type { FontStyle } from './catalog'

export interface LegendRun {
  text: string
  x: number
  y: number
  /** em */
  letterSpacing: number
  /**
   * The run continues the previous one on the same line: it starts where
   * that one ends, not at its own x (see LegendSpan.flows).
   */
  flows?: boolean
}

/** The text runs a legend draws: the file's tspans, or one run of replacement text. */
export function legendRuns(legend: DesignLegend, override: ElementStyleOverride | undefined): LegendRun[] {
  if (override?.text !== undefined) return [{ text: override.text, x: 0, y: 0, letterSpacing: legend.letterSpacing }]
  return legend.spans
}

export interface LegendFontSpec {
  family: string
  weight: number
  style: FontStyle
  size: number | null
}

export function legendFontSpec(legend: DesignLegend, override: ElementStyleOverride | undefined, theme: SVGTheme): LegendFontSpec {
  return {
    family: override?.fontFamily ?? theme.fontFamily,
    weight: override?.fontWeight ?? theme.fontWeight,
    style: override?.fontStyle ?? 'normal',
    size: override?.fontSize ?? legend.fontSize,
  }
}

/** Characters (other than whitespace) the font has no glyph for. */
export function missingGlyphs(font: Font, runs: LegendRun[]): string[] {
  const missing = new Set<string>()
  for (const run of runs) {
    for (const ch of run.text) {
      if (/\s/.test(ch)) continue
      const index = font.charToGlyphIndex(ch)
      if (index === null || index === undefined || index === 0) missing.add(ch)
    }
  }
  return [...missing]
}

/** Outline of a legend's text in the text's own coordinates (y down, baseline at the run's y). */
export function outlineRuns(font: Font, runs: LegendRun[], size: number): Path {
  const path = new Path()
  // Pen position after the previous run, as the browser advances it.
  let penX = 0, penY = 0
  for (const run of runs) {
    const x = run.flows ? penX : run.x
    const y = run.flows ? penY : run.y
    const options = { kerning: true, letterSpacing: run.letterSpacing }
    if (run.text !== '') path.extend(font.getPath(run.text, x, y, size, options))
    penX = x + font.getAdvanceWidth(run.text, size, options)
    penY = y
  }
  return path
}

/** Bounding box of an outline, or null when it draws nothing (empty or spaces only). */
export function pathBoxOf(path: Path): Box | null {
  if (path.commands.length === 0) return null
  const b = path.getBoundingBox()
  if (![b.x1, b.y1, b.x2, b.y2].every(Number.isFinite)) return null
  return { x: b.x1, y: b.y1, w: b.x2 - b.x1, h: b.y2 - b.y1 }
}

/**
 * Box of a legend's glyphs in the text's own coordinates, including its
 * stretch (scaleX/scaleY), but not its offset, rotation or flips.
 */
export function legendLocalBox(font: Font, legend: DesignLegend, override: ElementStyleOverride | undefined, size: number): Box | null {
  const box = pathBoxOf(outlineRuns(font, legendRuns(legend, override), size))
  if (!box) return null
  const sx = override?.scaleX ?? 1
  const sy = override?.scaleY ?? 1
  return { x: box.x * sx, y: box.y * sy, w: box.w * sx, h: box.h * sy }
}
