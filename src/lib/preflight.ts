import type { BoardPicture, ElementOverrides, ElementStyleOverride, SVGTheme } from '@/app/types'
import { blend, contrastRatio } from '@/lib/colorways'
import { variantKey } from '@/lib/fonts/catalog'
import { legendFontSpec, legendRuns, missingGlyphs, runsNeedShaping } from '@/lib/fonts/legend-outline'
import { BOARD_PICTURE_LAYER_ID, overlaps } from '@/lib/board-picture'
import { measureGroups, type FontLookup } from '@/lib/legend-geometry'
import { iconFill, keyFill } from '@/lib/selection'
import type { DesignKey, DesignModel } from '@/lib/svg/design-model'
import { centreOf, type Box, type Point } from '@/lib/svg/geometry'
import type { KeyTop } from '@/lib/svg/key-tops'

/**
 * Print preflight: what would come out wrong if the design were printed now,
 * found before exporting, each tied to the element it is about.
 *
 * - **Missing glyph** (error): a legend's font has no glyph for one of its
 *   characters. The export refuses it; the screen shows a stand-in.
 * - **Font unavailable** (error): a legend's font failed to load.
 * - **Off the keycap top** (warning): a legend or icon reaches past the top
 *   face of its keycap (key-tops.ts), where the cap curves away and printing
 *   is not reliable. Measured on the outlines, with rotation and flips.
 * - **Low contrast** (warning): a legend or icon whose colour (with its
 *   opacity) stands out less than 3:1 from its cap. Keys with a picture or
 *   the board picture under them are skipped: their background is not one colour.
 * - **Low resolution** (warning): a picture, or the board picture, prints at
 *   less than 150 dpi. Design units are PostScript points as printed (the
 *   templates are A3 at 72 units to the inch, and keys reach them unscaled).
 *
 * Hidden keys and layers are not checked: they are not exported.
 */

export type IssueSeverity = 'error' | 'warning'
export type IssueKind = 'missing-glyph' | 'font-error' | 'off-top' | 'low-contrast' | 'low-resolution'

export interface PreflightIssue {
  /** Unique within one result. */
  id: string
  kind: IssueKind
  severity: IssueSeverity
  /** The element the issue is about: a legend, icon or picture id, or the board picture's layer id. */
  elementId: string
  /** The key it is on; null for the board picture. */
  keyId: string | null
  message: string
}

export interface PreflightResult {
  issues: PreflightIssue[]
  /** Legends not checked yet because their font (or the text shaper) is still loading. */
  pending: number
}

export interface PreflightInput {
  /** The composed design. */
  design: DesignModel
  overrides: ElementOverrides
  theme: SVGTheme
  hiddenIds: ReadonlySet<string>
  /** Each key's top face (keyTops). */
  tops: ReadonlyMap<string, KeyTop>
  boardPicture: BoardPicture | null
  fontOf: FontLookup
  /** Load status of a font variant, by variantKey. */
  fontStatus: Readonly<Record<string, 'loading' | 'ready' | 'error'>>
  shaperReady: boolean
}

/** Units per inch as printed. */
export const UNITS_PER_INCH = 72
export const MIN_PRINT_DPI = 150
export const MIN_CONTRAST = 3
/** How far artwork may reach past the top face before it counts, in units (rounding and anti-aliasing). */
export const OFF_TOP_TOLERANCE = 0.5

const r1 = (n: number): string => String(Math.round(n * 10) / 10)

/** The box after the element's rotation and flips (about the key's centre), as the transform applies them. */
export function turnedBox(box: Box, pivot: Point, override: ElementStyleOverride | undefined): Box {
  const rotation = override?.rotation ?? 0
  if (rotation === 0 && !override?.flipX && !override?.flipY) return box
  const dx = override?.dx ?? 0, dy = override?.dy ?? 0
  const rad = (rotation * Math.PI) / 180
  const cos = Math.cos(rad), sin = Math.sin(rad)
  const corners = [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]].map(([x0, y0]) => {
    // The offset is applied last (outermost), so take it off, flip and turn about the pivot, and put it back.
    let x = x0 - dx, y = y0 - dy
    if (override?.flipX) x = 2 * pivot.x - x
    if (override?.flipY) y = 2 * pivot.y - y
    const rx = pivot.x + (x - pivot.x) * cos - (y - pivot.y) * sin
    const ry = pivot.y + (x - pivot.x) * sin + (y - pivot.y) * cos
    return [rx + dx, ry + dy]
  })
  const xs = corners.map(c => c[0]), ys = corners.map(c => c[1])
  const x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

/** How far `box` reaches past each side of `face`, in units (0 where it does not). */
function overhang(box: Box, face: Box): { side: string; by: number }[] {
  return [
    { side: 'left', by: face.x - box.x },
    { side: 'right', by: box.x + box.w - (face.x + face.w) },
    { side: 'top', by: face.y - box.y },
    { side: 'bottom', by: box.y + box.h - (face.y + face.h) },
  ].filter(o => o.by > OFF_TOP_TOLERANCE)
}

const describe = (text: string): string => `“${text.length > 24 ? `${text.slice(0, 24)}…` : text}”`

export function preflight(input: PreflightInput): PreflightResult {
  const { design, overrides, theme, hiddenIds, tops, fontOf } = input
  const issues: PreflightIssue[] = []
  let pending = 0
  const add = (issue: Omit<PreflightIssue, 'id'>) => issues.push({ ...issue, id: `${issue.kind}:${issue.elementId}` })

  const board = input.boardPicture && !hiddenIds.has(BOARD_PICTURE_LAYER_ID) ? input.boardPicture : null

  for (const key of design.keys) {
    if (hiddenIds.has(key.id)) continue
    const top = tops.get(key.id)
    const cap = keyFill(key, overrides, theme)
    const pictured = key.images.some(image => !hiddenIds.has(image.id)) || (board !== null && overlaps(board.box, key.box))
    const pivot = centreOf(key.box)
    const where = keyLabel(key)

    const offTop = (elementId: string, label: string, box: Box | null) => {
      if (!top || !box) return
      const sides = overhang(turnedBox(box, pivot, overrides[elementId]), top.box)
      if (sides.length === 0) return
      const worst = sides.reduce((a, b) => (b.by > a.by ? b : a))
      add({
        kind: 'off-top', severity: 'warning', elementId, keyId: key.id,
        message: `${label} on ${where} runs ${r1(worst.by)} units past the keycap top (${sides.map(s => s.side).join(', ')}), where printing is not reliable.`,
      })
    }
    const contrast = (elementId: string, label: string, ink: string, opacity: number | undefined) => {
      if (pictured) return
      const seen = blend(ink, cap, (opacity ?? 100) / 100)
      const ratio = contrastRatio(seen, cap)
      if (ratio >= MIN_CONTRAST) return
      add({
        kind: 'low-contrast', severity: 'warning', elementId, keyId: key.id,
        message: `${label} on ${where} barely stands out from its cap (${ratio.toFixed(1)}:1; aim for ${MIN_CONTRAST}:1 or more).`,
      })
    }

    for (const legendId of key.legendIds) {
      if (hiddenIds.has(legendId)) continue
      const legend = design.legendById.get(legendId)
      if (!legend) continue
      const override = overrides[legendId]
      const text = override?.text ?? legend.text
      if (text.trim() === '') continue
      const label = describe(text)
      contrast(legendId, label, override?.fill ?? legend.classFill ?? '#000000', override?.opacity)

      const spec = legendFontSpec(legend, override, theme)
      if (spec.size === null) continue
      const fontName = `${spec.family} ${spec.weight}${spec.style === 'italic' ? ' italic' : ''}`
      if (input.fontStatus[variantKey(spec.family, spec.weight, spec.style)] === 'error') {
        add({ kind: 'font-error', severity: 'error', elementId: legendId, keyId: key.id, message: `${label} on ${where}: the font ${fontName} could not be loaded, so it cannot be exported.` })
        continue
      }
      const font = fontOf(spec.family, spec.weight, spec.style)
      const runs = legendRuns(legend, override)
      if (!font || (runsNeedShaping(runs) && !input.shaperReady)) {
        pending++
        continue
      }
      const missing = missingGlyphs(font, runs)
      if (missing.length > 0) {
        add({
          kind: 'missing-glyph', severity: 'error', elementId: legendId, keyId: key.id,
          message: `${label} on ${where}: ${fontName} has no glyph for ${missing.map(ch => `“${ch}”`).join(', ')}. Pick a font that has it.`,
        })
        continue
      }
      const measured = measureGroups([{ key, legends: [legend], icons: [], images: [] }], overrides, theme, fontOf)
      offTop(legendId, label, measured.ok ? measured.groups[0].members[0]?.box ?? null : null)
    }

    for (const icon of key.icons) {
      if (hiddenIds.has(icon.id)) continue
      const override = overrides[icon.id]
      const label = 'An icon'
      contrast(icon.id, label, iconFill(icon, override), override?.opacity)
      const measured = measureGroups([{ key, legends: [], icons: [icon], images: [] }], overrides, theme, fontOf)
      offTop(icon.id, label, measured.ok ? measured.groups[0].members[0]?.box ?? null : null)
    }

    for (const image of key.images) {
      if (hiddenIds.has(image.id)) continue
      const override = overrides[image.id]
      const dpi = (image.width / (image.box.w * (override?.scaleX ?? 1))) * UNITS_PER_INCH
      if (dpi < MIN_PRINT_DPI) {
        add({
          kind: 'low-resolution', severity: 'warning', elementId: image.id, keyId: key.id,
          message: `The picture ${describe(image.name || 'picture')} on ${where} prints at about ${Math.round(dpi)} dpi and may look soft; ${MIN_PRINT_DPI} dpi or more looks sharp.`,
        })
      }
    }
  }

  if (board) {
    const dpi = (board.width / board.box.w) * UNITS_PER_INCH
    if (dpi < MIN_PRINT_DPI) {
      add({
        kind: 'low-resolution', severity: 'warning', elementId: BOARD_PICTURE_LAYER_ID, keyId: null,
        message: `The board picture prints at about ${Math.round(dpi)} dpi and may look soft; ${MIN_PRINT_DPI} dpi or more looks sharp (use a larger picture, or make it smaller on the board).`,
      })
    }
  }

  const rank: Record<IssueSeverity, number> = { error: 0, warning: 1 }
  issues.sort((a, b) => rank[a.severity] - rank[b.severity])
  return { issues, pending }
}

/** A key as people name it: its legends ("Esc", "A"), else its id. */
function keyLabel(key: DesignKey): string {
  // Keys without legends are named by kind and size: "Icon key (1.25u)".
  if (/ key \(/.test(key.name)) return `the ${key.name.charAt(0).toLowerCase()}${key.name.slice(1)}`
  return key.name ? `the ${key.name} key` : key.id
}
