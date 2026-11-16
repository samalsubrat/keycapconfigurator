import { Path, type Font } from 'opentype.js'
import type { ElementStyleOverride, SVGTheme } from '@/app/types'
import type { DesignLegend } from '@/lib/svg/design-model'
import type { Box } from '@/lib/svg/geometry'
import type { FontStyle } from './catalog'
import { needsShaping, shapeText } from './shaping'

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
  /** 'end': the run ends at x instead of starting there (DesignLegend.textAnchor). */
  anchor?: 'end'
}

/** The text runs a legend draws: the file's tspans, or one run of replacement text. */
export function legendRuns(legend: DesignLegend, override: ElementStyleOverride | undefined): LegendRun[] {
  const anchor = legend.textAnchor
  if (override?.text !== undefined) return [{ text: override.text, x: 0, y: 0, letterSpacing: legend.letterSpacing, anchor }]
  return anchor ? legend.spans.map(span => ({ ...span, anchor })) : legend.spans
}

/** Whether any run needs the text shaper (shaping.ts) to be measured or outlined. */
export function runsNeedShaping(runs: LegendRun[]): boolean {
  return runs.some(run => needsShaping(run.text))
}

export interface LegendFontSpec {
  family: string
  weight: number
  style: FontStyle
  size: number | null
}

/** The weight of `weights` nearest to `wanted` (ties go to the heavier one, as CSS does above 500). */
export function nearestWeight(weights: readonly number[], wanted: number): number {
  let best = weights[0] ?? wanted
  for (const w of weights) {
    const d = Math.abs(w - wanted), bestD = Math.abs(best - wanted)
    if (d < bestD || (d === bestD && w > best)) best = w
  }
  return best
}

/**
 * The font a legend is drawn in: its overrides, else the font its language
 * gives it (a font for its script, at the weight nearest the theme's), else
 * the theme's.
 */
export function legendFontSpec(
  legend: DesignLegend,
  override: ElementStyleOverride | undefined,
  theme: Pick<SVGTheme, 'fontFamily' | 'fontWeight'>,
): LegendFontSpec {
  const ownFont = override?.fontFamily === undefined ? legend.font : undefined
  return {
    family: override?.fontFamily ?? ownFont?.family ?? theme.fontFamily,
    weight: override?.fontWeight ?? (ownFont ? nearestWeight(ownFont.weights, theme.fontWeight) : theme.fontWeight),
    style: override?.fontStyle ?? 'normal',
    size: override?.fontSize ?? legend.fontSize,
  }
}

/** Format characters (joiners, direction marks) draw nothing and need no glyph. */
const FORMAT = /\p{Cf}/u

/** Characters (other than whitespace and format characters) the font has no glyph for. */
export function missingGlyphs(font: Font, runs: LegendRun[]): string[] {
  const missing = new Set<string>()
  for (const run of runs) {
    for (const ch of run.text) {
      if (/\s/.test(ch) || FORMAT.test(ch)) continue
      const index = font.charToGlyphIndex(ch)
      if (index === null || index === undefined || index === 0) missing.add(ch)
    }
  }
  return [...missing]
}

function translatePath(path: Path, dx: number): Path {
  if (dx === 0) return path
  const out = new Path()
  for (const c of path.commands) {
    if (c.type === 'M') out.moveTo(c.x + dx, c.y)
    else if (c.type === 'L') out.lineTo(c.x + dx, c.y)
    else if (c.type === 'Q') out.quadraticCurveTo(c.x1 + dx, c.y1, c.x + dx, c.y)
    else if (c.type === 'C') out.curveTo(c.x1 + dx, c.y1, c.x2 + dx, c.y2, c.x + dx, c.y)
    else out.close()
  }
  return out
}

/** One run's outline starting at x, and its advance. Text that needs shaping is shaped (shaping.ts). */
function drawRun(font: Font, run: LegendRun, x: number, y: number, size: number): { path: Path; advance: number } {
  if (needsShaping(run.text)) return shapeText(font, run.text, x, y, size, run.letterSpacing)
  const options = { kerning: true, letterSpacing: run.letterSpacing }
  return {
    path: run.text === '' ? new Path() : font.getPath(run.text, x, y, size, options),
    advance: font.getAdvanceWidth(run.text, size, options),
  }
}

/**
 * Outline of a legend's text in the text's own coordinates (y down, baseline
 * at the run's y). Runs that need shaping require the shaper to be loaded
 * (shaping.ts `ensureShaper`); `runsNeedShaping` tells which.
 */
export function outlineRuns(font: Font, runs: LegendRun[], size: number): Path {
  const path = new Path()
  // Pen position after the previous run, as the browser advances it.
  let penX = 0, penY = 0
  for (const run of runs) {
    const x = run.flows ? penX : run.x
    const y = run.flows ? penY : run.y
    const drawn = drawRun(font, run, x, y, size)
    const start = run.anchor === 'end' && !run.flows ? x - drawn.advance : x
    path.extend(translatePath(drawn.path, start - x))
    penX = start + drawn.advance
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
